import { onlyOperations, type PolicyScope } from "./audience.ts";
import { severityByCaller } from "./callers.ts";
import {
	accepts,
	allAccept,
	requiresPresence,
	uriPatterns,
	valueAt,
} from "./pattern.ts";
import { namedCallerHits, severityOfHits } from "./probe-rules.ts";
import { PROBES, SECRET_PROBE_ID } from "./probes.ts";
import { finding, type RuleInput } from "./rule-input.ts";
import { type MatchoNode, type Way, wayPatterns } from "./tree.ts";
import type { Finding, Severity } from "./types.ts";

/** Resources that decide who can do what: writing one gives any permission. */
const CONTROL_TYPES = [
	"AccessPolicy",
	"Client",
	"User",
	"Role",
	"TokenIntrospector",
	"IdentityProvider",
	"AuthConfig",
	"Session",
	"Grant",
];

/** Resources that return a secret as plain text; verified on Aidbox. */
const PLAIN_SECRET_TYPES = [
	"IdentityProvider",
	"TokenIntrospector",
	"AwsAccount",
	"GcpServiceAccount",
	"AzureAccount",
	"AuthConfig",
];

/** Resources that hold hashes of secrets or the access rules. */
const HASH_AND_RULE_TYPES = ["Client", "User", "Session", "AccessPolicy"];

/** Administrative endpoints that give full access: SQL, RPC, import and load. */
const ADMIN_ENDPOINTS = PROBES.filter(
	(probe) => probe.surface === "admin" && probe.escalation,
);

/** Endpoints that export the data of all patients. */
const EXPORT_ENDPOINTS = [
	["get", "start-fhir-system-level-export", "/fhir/$export"],
	["get", "start-system-level-export", "/$export"],
	["get", "start-fhir-patient-level-export", "/fhir/Patient/$export"],
	["get", "start-patient-level-export", "/Patient/$export"],
	["post", "post-start-fhir-patient-level-export", "/fhir/Patient/$export"],
	["post", "post-start-patient-level-export", "/Patient/$export"],
].map(([method = "", op = "", uri = ""]) => ({ method, op, uri }));

/** Operation ids that serve a method on a resource; verified on Aidbox. */
const METHOD_OPERATIONS: Record<string, string[]> = {
	get: ["FhirSearch", "FhirRead", "Search", "Read"],
	post: ["FhirCreate", "Create"],
	put: ["FhirUpdate", "Update"],
	patch: ["FhirPatch", "Patch"],
	delete: ["FhirDelete", "Delete"],
};

/** Methods that create or change a resource; deleting one grants nothing. */
const WRITE_METHODS = ["put", "post", "patch"];

type Reach = "named" | "broad";

function candidateUris(type: string, method: string): string[] {
	const collection = [`/fhir/${type}`, `/${type}`];
	const instance = collection.map((uri) => `${uri}/ap-probe`);
	if (method === "post") return collection;
	return method === "get" ? [...collection, ...instance] : instance;
}

/** The text of a pattern names the resource type as a whole word. */
function mentions(pattern: unknown, type: string): boolean {
	return new RegExp(`(^|[^A-Za-z])${type}([^A-Za-z]|$)`).test(
		JSON.stringify(pattern ?? ""),
	);
}

/** The links and the patterns let the operation of the method through. */
export function operationAllows(
	scope: PolicyScope,
	nodes: MatchoNode[],
	method: string,
): boolean {
	const linked = onlyOperations(scope);
	return (METHOD_OPERATIONS[method] ?? []).some(
		(id) =>
			(!linked || linked.includes(id)) &&
			allAccept(nodes, ["operation", "id"], id),
	);
}

/** How the patterns that must pass together reach a method on a resource type. */
function reachOfType(
	scope: PolicyScope,
	nodes: MatchoNode[],
	type: string,
	method: string,
): Reach | undefined {
	const methodAllowed =
		allAccept(nodes, ["request-method"], method) &&
		operationAllows(scope, nodes, method);
	if (!methodAllowed || !allAccept(nodes, ["params", "resource/type"], type)) {
		return undefined;
	}
	const uris = nodes.filter(({ pattern }) => "uri" in pattern);
	const typed = nodes.some(
		({ pattern }) =>
			valueAt(pattern, ["params", "resource/type"]) !== undefined,
	);
	const named = nodes.some(
		({ pattern }) =>
			mentions(pattern.uri, type) || mentions(pattern.params, type),
	);
	if (named) return "named";
	if (uris.length === 0) {
		const byOperation =
			onlyOperations(scope) !== undefined ||
			nodes.some(({ pattern }) => "operation" in pattern);
		return typed || byOperation ? "broad" : undefined;
	}
	const accepted = candidateUris(type, method).some((uri) =>
		uris.every(({ pattern }) => accepts(pattern.uri, uri)),
	);
	return accepted ? "broad" : undefined;
}

/** A `uri` pattern contains the text; in a regex the `$` of `/$sql` is written as `\$`. */
function quotes(nodes: MatchoNode[], text: string): boolean {
	return nodes
		.flatMap(uriPatterns)
		.some(({ pattern }) => pattern.replaceAll("\\$", "$").includes(text));
}

/** Administrative endpoints that the patterns reach; they have no resource type. */
function reachesAdmin(scope: PolicyScope, nodes: MatchoNode[]): string[] {
	const linked = onlyOperations(scope);
	const uris = nodes.filter(({ pattern }) => "uri" in pattern);
	const typed = nodes.some(({ pattern }) =>
		requiresPresence(valueAt(pattern, ["params", "resource/type"])),
	);
	if (uris.length === 0 || typed) return [];
	return ADMIN_ENDPOINTS.filter(
		({ op, request }) =>
			(!linked || linked.includes(op)) &&
			allAccept(nodes, ["request-method"], request["request-method"]) &&
			allAccept(nodes, ["operation", "id"], op) &&
			(uris.every(({ pattern }) => accepts(pattern.uri, request.uri)) ||
				quotes(uris, request.uri)),
	).map(({ request }) => request.uri);
}

const RANK: Severity[] = ["high", "medium", "info"];

interface Access {
	severity: Severity;
	access: "admin" | "write" | "plain" | "read" | "export";
	targets: string[];
	/** Other resources that the same patterns let the caller read. */
	also?: string[];
}

function writeReach(
	scope: PolicyScope,
	nodes: MatchoNode[],
	type: string,
): boolean {
	return WRITE_METHODS.some((method) =>
		reachOfType(scope, nodes, type, method),
	);
}

/** Access to secrets: a pattern that names the resource says so openly, a broad one hides it. */
function readAccess(
	scope: PolicyScope,
	nodes: MatchoNode[],
	byCaller: Severity,
): Access | undefined {
	const readable = (types: string[]) =>
		types.filter((type) => reachOfType(scope, nodes, type, "get"));
	const plain = readable(PLAIN_SECRET_TYPES);
	const other = readable(HASH_AND_RULE_TYPES);
	if (plain.length + other.length === 0) return undefined;
	const hidden = [...plain, ...other].some(
		(type) => reachOfType(scope, nodes, type, "get") === "broad",
	);
	if (plain.length === 0) {
		const severity = hidden ? "medium" : "info";
		return { severity, access: "read", targets: other };
	}
	const severity = hidden ? byCaller : statedOpenly(byCaller);
	return { severity, access: "plain", targets: plain, also: other };
}

/** One step lower, for access that the policy states openly. */
function statedOpenly(severity: Severity): Severity {
	return severity === "high" ? "medium" : "info";
}

/**
 * Export of all patients. A pattern that is meant for one id, such as
 * `Patient/[^/]+`, matches `Patient/$export` too; that is not stated openly.
 */
function exportAccess(
	scope: PolicyScope,
	nodes: MatchoNode[],
	byCaller: Severity,
): Access | undefined {
	const linked = onlyOperations(scope);
	const uris = nodes.filter(({ pattern }) => "uri" in pattern);
	// An export has no resource id, so a condition on the id refuses it.
	const byId = nodes.some(({ pattern }) => {
		const id = valueAt(pattern, ["params", "resource/id"]);
		return id !== undefined && id !== "nil?";
	});
	if (uris.length === 0 || byId) return undefined;
	const reached = EXPORT_ENDPOINTS.filter(
		({ method, op, uri }) =>
			(!linked || linked.includes(op)) &&
			allAccept(nodes, ["request-method"], method) &&
			allAccept(nodes, ["operation", "id"], op) &&
			uris.every(({ pattern }) => accepts(pattern.uri, uri)),
	);
	if (reached.length === 0) return undefined;
	const open = quotes(uris, "$export");
	return {
		severity: open ? statedOpenly(byCaller) : byCaller,
		access: "export",
		targets: [...new Set(reached.map(({ uri }) => uri))],
	};
}

/** The most dangerous thing the patterns that must pass together give access to. */
function wayAccess(
	scope: PolicyScope,
	nodes: MatchoNode[],
	byCaller: Severity,
): Access | undefined {
	const admin = reachesAdmin(scope, nodes);
	if (admin.length > 0) {
		return { severity: byCaller, access: "admin", targets: admin };
	}
	const written = CONTROL_TYPES.filter((type) =>
		writeReach(scope, nodes, type),
	);
	if (written.length > 0) {
		return { severity: byCaller, access: "write", targets: written };
	}
	const read = readAccess(scope, nodes, byCaller);
	const exported = exportAccess(scope, nodes, byCaller);
	if (!read || !exported) return read ?? exported;
	const worse = RANK.indexOf(exported.severity) < RANK.indexOf(read.severity);
	return worse ? exported : read;
}

function fromPatterns(input: RuleInput, ways: Way[]): Finding[] {
	const found = ways.flatMap((way) => {
		const nodes = wayPatterns(way) ?? [];
		const byCaller = severityByCaller(input, way);
		const access = wayAccess(input.scope, nodes, byCaller);
		const at = nodes.find(({ pattern }) => "uri" in pattern) ?? nodes[0];
		return access && at ? [{ access, at }] : [];
	});
	found.sort(
		(a, b) => RANK.indexOf(a.access.severity) - RANK.indexOf(b.access.severity),
	);
	const [worst] = found;
	if (!worst) return [];
	const { severity, access, targets, also = [] } = worst.access;
	const details = {
		access,
		targets: targets.join(", "),
		also: also.join(", "),
	};
	return [finding(input, "AP024", severity, worst.at.path, { details })];
}

/** Engines that the patterns do not describe: there the simulated requests decide. */
function fromProbes(input: RuleInput): Finding[] {
	const { hits, subject } = namedCallerHits(input, "security-read");
	if (hits.length === 0) return [];
	const plain = hits.some(({ probeId }) => probeId === SECRET_PROBE_ID);
	const details = plain
		? { access: "plain", targets: "IdentityProvider", subject }
		: { access: "read", targets: "AccessPolicy, Client", subject };
	const severity = plain ? severityOfHits(input, hits) : "medium";
	const probe = { confirmed: true, passed: hits };
	return [finding(input, "AP024", severity, [], { details, probe })];
}

/**
 * AP024: the policy gives a caller it names access to an administrative
 * endpoint, or to the resources that control access or hold secrets. It is
 * found in the patterns, so it also sees what a fixed simulated request misses:
 * a pattern on the resource id, or a resource type that no probe covers.
 */
export function controlAccess(input: RuleInput, ways: Way[]): Finding[] {
	const found = fromPatterns(input, ways);
	return found.length > 0 ? found : fromProbes(input);
}
