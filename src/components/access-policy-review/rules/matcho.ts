import type { PolicyScope } from "./audience.ts";
import { callerOnlyPath, severityByCaller, wayCaller } from "./callers.ts";
import { IDENTITY_ROOTS } from "./engine-rules.ts";
import {
	accepts,
	allAccept,
	hasKey,
	isPathReference,
	namesResource,
	requiresPresence,
	uriPatterns,
	valueAt,
	walk,
} from "./pattern.ts";
import {
	finding,
	isObject,
	namesAccounts,
	type RuleInput,
	settingFlag,
	severityByReach,
} from "./rule-input.ts";
import { type MatchoNode, matchoNodes, type NodeAt, type Way } from "./tree.ts";
import type { Finding, Severity } from "./types.ts";

function allowsMethod(pattern: Record<string, unknown>, method: string) {
	return (
		!("request-method" in pattern) || accepts(pattern["request-method"], method)
	);
}

/**
 * AP007 severity of a `.path` comparison whose target is not required, or
 * undefined when the target is there anyway: a user or a client always has an
 * id, and a reference that the pattern requires normally has one too.
 */
function referenceSeverity(
	input: RuleInput,
	pattern: Record<string, unknown>,
	target: string[],
	underIdentity: boolean,
): Severity | undefined {
	if (requiresPresence(valueAt(pattern, target))) return undefined;
	const ownerRequired = requiresPresence(valueAt(pattern, target.slice(0, -1)));
	if (target.at(-1) === "id" && ownerRequired) {
		return target.length > 2 ? "info" : undefined;
	}
	// Under `user` the comparison needs that map to exist, so anonymous requests fail.
	return underIdentity ? "medium" : severityByReach(input);
}

/**
 * AP007: a `.path` comparison passes when both sides are missing and the map
 * that holds the compared key exists. Checked when either side is about the
 * caller, and the referenced path is not required.
 */
export function pathWithoutPresent(
	input: RuleInput,
	node: MatchoNode,
): Finding[] {
	const findings: Finding[] = [];
	walk(node.pattern, node.path, (value, path) => {
		if (!isPathReference(value)) return;
		const target = value.slice(1).split(".");
		const isIdentity = (root: unknown) => IDENTITY_ROOTS.includes(String(root));
		const underIdentity = isIdentity(path[node.path.length]);
		if (!underIdentity && !isIdentity(target[0])) return;
		const severity = referenceSeverity(
			input,
			node.pattern,
			target,
			underIdentity,
		);
		if (!severity) return;
		const details = { value };
		findings.push(finding(input, "AP007", severity, path, { details }));
	});
	return findings;
}

/** AP008: `$not` on the user or the client also matches a request without them. */
export function notOnIdentity(input: RuleInput, node: MatchoNode): Finding[] {
	const findings: Finding[] = [];
	for (const root of IDENTITY_ROOTS) {
		const subtree = node.pattern[root];
		if (!isObject(subtree) || requiresPresence(subtree)) continue;
		walk(subtree, [...node.path, root], (value, path) => {
			if (!isObject(value) || !("$not" in value)) return;
			const at = [...path, "$not"];
			const details = { root };
			findings.push(
				finding(input, "AP008", severityByReach(input), at, { details }),
			);
		});
	}
	return findings;
}

/**
 * AP010: matcho ignores the keys next to `$one-of`. Takes the pattern as
 * written, so that keys next to a top-level `$one-of` are seen too.
 */
export function oneOfSiblings(input: RuleInput, node: MatchoNode): Finding[] {
	const findings: Finding[] = [];
	const severity = namesAccounts(input) ? "medium" : "high";
	walk(node.pattern, node.path, (value, path) => {
		if (!isObject(value) || !("$one-of" in value)) return;
		const siblings = Object.keys(value).filter((key) => key !== "$one-of");
		if (siblings.length === 0) return;
		const details = { keys: siblings.join(", ") };
		findings.push(finding(input, "AP010", severity, path, { details }));
	});
	return findings;
}

/** Split a regex on `|` outside groups and character classes. */
function regexAlternatives(body: string): string[] {
	const parts = [""];
	let depth = 0;
	let inClass = false;
	for (const token of body.match(/\\.|[^\\]|\\$/g) ?? []) {
		if (inClass) inClass = token !== "]";
		else if (token === "[") inClass = true;
		else if (token === "(") depth += 1;
		else if (token === ")") depth -= 1;
		if (token === "|" && depth === 0 && !inClass) parts.push("");
		else parts[parts.length - 1] += token;
	}
	return parts;
}

function isEndAnchored(part: string): boolean {
	return /(?<!\\)(\\\\)*\$$/.test(part) || part.endsWith(".*");
}

/** `.*` right after a name: `/Session.*` also matches `/SessionLog`. */
function endsInsideName(part: string): boolean {
	return /[A-Za-z0-9]\.\*$/.test(part);
}

type Anchor = "both" | "start" | "end" | "prefix";

/** What makes a regex match more than it reads, in at least one of its alternatives. */
function missingAnchor(pattern: string): Anchor | undefined {
	if (!pattern.startsWith("#")) return undefined;
	const parts = regexAlternatives(pattern.slice(1));
	const start = parts.some((part) => !part.startsWith("^"));
	const end = !parts.every(isEndAnchored);
	if (start) return end ? "both" : "start";
	if (end) return "end";
	return parts.some(endsInsideName) ? "prefix" : undefined;
}

/**
 * AP011: a `uri` regex without anchors matches a substring, and one that ends
 * inside a name matches longer names. Not reported next to `operation`, which
 * already names the endpoint.
 */
export function unanchoredUri(input: RuleInput, node: MatchoNode): Finding[] {
	if ("operation" in node.pattern) return [];
	return uriPatterns(node).flatMap(({ pattern, path }) => {
		const missing = missingAnchor(pattern);
		if (!missing) return [];
		const anchor = missing === "both" ? "start" : missing;
		const details = { pattern: pattern.slice(1), anchor };
		return [finding(input, "AP011", "medium", path, { details })];
	});
}

/**
 * AP012: the patterns that must pass together name a URI or a resource type
 * but not the HTTP method.
 */
export function methodNotRestricted(
	input: RuleInput,
	nodes: MatchoNode[],
): Finding[] {
	const restricted =
		hasKey(nodes, "request-method") || hasKey(nodes, "operation");
	const named = nodes.find(namesResource);
	if (!named || restricted || input.scope.ops.length > 0) return [];
	return [finding(input, "AP012", "medium", named.path)];
}

/**
 * AP018: the conditions that must pass together say who the caller is but not
 * what is requested, so a matching caller is allowed every request, SQL
 * included. Only a note for a SMART token, which its scopes limit.
 */
export function requestNotRestricted(input: RuleInput, way: Way): Finding[] {
	const path = callerOnlyPath(way);
	if (!path || input.scope.ops.length > 0) return [];
	const scoped = wayCaller(way)?.scoped;
	const severity = scoped ? "info" : severityByCaller(input, way);
	const details = { scopeNote: scoped ? SCOPE_NOTE : "" };
	return [finding(input, "AP018", severity, path, { details })];
}

const SCOPE_NOTE =
	" Aidbox also checks each request against the SMART scopes of the token, so the scopes set the limit.";

/** AP019: a regex on the user, client or token without anchors matches a substring. */
export function unanchoredIdentityRegex(
	input: RuleInput,
	node: MatchoNode,
): Finding[] {
	const findings: Finding[] = [];
	for (const root of IDENTITY_ROOTS) {
		walk(node.pattern[root], [...node.path, root], (value, path) => {
			if (typeof value !== "string") return;
			const anchor = missingAnchor(value);
			if (!anchor || anchor === "prefix") return;
			const field = path
				.slice(node.path.length)
				.filter((key) => !String(key).startsWith("$"))
				.join(".");
			const details = { pattern: value.slice(1), anchor, field };
			findings.push(finding(input, "AP019", "medium", path, { details }));
		});
	}
	return findings;
}

const SAMPLE_SEARCH_URIS = [
	"/fhir/Patient",
	"/fhir/Observation",
	"/fhir/Encounter",
	"/fhir/Practitioner",
	"/Patient",
];

const SEARCH_SUFFIX = "/_search";

/** Type-level search URIs worth trying against a `uri` pattern. */
function searchUrisFor(pattern: string): string[] {
	if (!pattern.startsWith("#")) {
		const uri = pattern.endsWith(SEARCH_SUFFIX)
			? pattern.slice(0, -SEARCH_SUFFIX.length)
			: pattern;
		return /^(\/fhir)?\/[A-Z][A-Za-z]*$/.test(uri) ? [uri] : [];
	}
	const words = pattern.match(/[A-Z][A-Za-z]+/g) ?? [];
	return [...SAMPLE_SEARCH_URIS, ...words.map((word) => `/fhir/${word}`)];
}

/** Every `uri` pattern of the nodes accepts the same type-level search URI. */
export function acceptsSearchUri(nodes: MatchoNode[], suffix: string): boolean {
	const withUri = nodes.filter(({ pattern }) => "uri" in pattern);
	return withUri
		.flatMap(uriPatterns)
		.flatMap((uri) => searchUrisFor(uri.pattern))
		.some((uri) =>
			withUri.every(({ pattern }) => accepts(pattern.uri, uri + suffix)),
		);
}

/** A way to search: operation ids are verified on Aidbox. */
interface SearchKind {
	method: string;
	ops: string[];
	uriSuffix: string;
	/** Request fields that carry the search parameters. */
	fields: string[];
}

export const GET_SEARCH: SearchKind = {
	method: "get",
	ops: ["FhirSearch", "Search"],
	uriSuffix: "",
	fields: ["params"],
};

/** The form body of `POST _search` reaches the policy in `body`, not in `params`. */
export const POST_SEARCH: SearchKind = {
	method: "post",
	ops: ["FhirPostSearch", "Search-post"],
	uriSuffix: SEARCH_SUFFIX,
	fields: ["params", "body"],
};

/** The `operation.id` conditions accept a search; undefined when there are none. */
function searchByOperation(nodes: MatchoNode[], kind: SearchKind) {
	const ids = nodes
		.map(({ pattern }) => valueAt(pattern, ["operation", "id"]))
		.filter((id) => id !== undefined);
	if (ids.length === 0) return undefined;
	return kind.ops.some((op) => ids.every((id) => accepts(id, op)));
}

export function opensSearch(
	scope: PolicyScope,
	nodes: MatchoNode[],
	kind: SearchKind,
): boolean {
	const onlyThroughOps = scope.ops.length > 0 && scope.subjects.length === 0;
	const linked = scope.ops.some((op) => kind.ops.includes(op));
	const allowed = nodes.every(({ pattern }) =>
		allowsMethod(pattern, kind.method),
	);
	if (!allowed || (onlyThroughOps && !linked)) return false;
	const byOperation = searchByOperation(nodes, kind);
	if (!hasKey(nodes, "uri")) return byOperation ?? linked;
	return byOperation !== false && acceptsSearchUri(nodes, kind.uriSuffix);
}

/** The way lets a search of the type through, by GET or by POST `_search`. */
export function opensAnySearch(scope: PolicyScope, nodes: MatchoNode[]) {
	return [GET_SEARCH, POST_SEARCH].some((kind) =>
		opensSearch(scope, nodes, kind),
	);
}

const INCLUDE_FORMS = ["_include", "_revinclude"].flatMap((name) => [
	name,
	`${name}:iterate`,
	`${name}:recurse`,
	`${name}:logical`,
]);

/** Search parameters that return other resources; matcho sees each form as its own key. */
const UNSAFE_SEARCH_PARAMS = [...INCLUDE_FORMS, "_with", "_assoc"];

/** Unsafe parameters that the nodes do not refuse with `nil?` in one of the fields. */
function acceptedUnsafeParams(nodes: MatchoNode[], fields: string[]): string[] {
	const refused = (field: string, name: string) =>
		nodes.some(({ pattern }) => valueAt(pattern, [field, name]) === "nil?");
	return UNSAFE_SEARCH_PARAMS.filter((name) =>
		fields.some((field) => !refused(field, name)),
	);
}

const DEFINITION_TYPE =
	/^(\w*Definition|ValueSet|CodeSystem|ConceptMap|NamingSystem|SearchParameter|CapabilityStatement|ImplementationGuide)$/;

/** Search only on definitions, to which patient data rarely refers. */
export function onlyDefinitions(nodes: MatchoNode[]): boolean {
	const conditions = nodes.flatMap(({ pattern }) => [
		pattern.uri,
		valueAt(pattern, ["params", "resource/type"]),
	]);
	const types = JSON.stringify(conditions).match(/[A-Z][A-Za-z]+/g) ?? [];
	return types.length > 0 && types.every((type) => DEFINITION_TYPE.test(type));
}

/** The conditions on `query-string` let one of the query strings through. */
export function acceptsQuery(nodes: MatchoNode[], queries: string[]): boolean {
	return queries.some((query) => allAccept(nodes, ["query-string"], query));
}

const INCLUDE_QUERIES = [
	"_revinclude=Observation:subject",
	"%5Frevinclude=Observation:subject",
];

const SQL_READS_SEARCH = /_(rev)?include|query-string|\{\{!?\s*params\s*\}\}/;

/**
 * The leaf does not compare the parameter names with a pattern, so it cannot refuse
 * an include. In a JSON Schema `additionalProperties` skips the names that start
 * with an underscore; `propertyNames` and `patternProperties` see them (verified on Aidbox).
 */
function ignoresSearchParams({ node }: NodeAt): boolean {
	if (node.engine === "sql") {
		return !SQL_READS_SEARCH.test(node.sql?.query ?? "");
	}
	if (node.engine === "json-schema") {
		return !/"(propertyNames|patternProperties|query-string)"/.test(
			JSON.stringify(node.schema),
		);
	}
	return node.engine === "matcho" || node.engine === "allow";
}

/**
 * AP013: search is open with parameters that return other resources, and Aidbox
 * does not authorize them.
 */
export function unsafeSearchParams(input: RuleInput, way: Way): Finding[] {
	const nodes = way.every(ignoresSearchParams) ? matchoNodes(way) : [];
	const authorized = settingFlag(
		input.ctx.settings["fhir.search.authorize-inline-requests"],
	);
	if (authorized || nodes.length === 0) return [];
	const accepted = (kind: SearchKind) =>
		opensSearch(input.scope, nodes, kind)
			? acceptedUnsafeParams(nodes, kind.fields)
			: [];
	const byGet = acceptsQuery(nodes, INCLUDE_QUERIES)
		? accepted(GET_SEARCH)
		: [];
	if (byGet.length === 0 && accepted(POST_SEARCH).length === 0) return [];
	const all = byGet.length === UNSAFE_SEARCH_PARAMS.length;
	const details = {
		gap: byGet.length === 0 ? "post" : all ? "all" : "some",
		accepted: byGet.join(", "),
	};
	const at = nodes.find(({ pattern }) => "uri" in pattern) ?? nodes[0];
	const severity = onlyDefinitions(nodes)
		? "medium"
		: severityByCaller(input, way);
	return [finding(input, "AP013", severity, at?.path ?? [], { details })];
}

/** The node lets a request reach `POST /$graphql`; used when probes did not run. */
export function allowsGraphql(node: MatchoNode): boolean {
	const { pattern } = node;
	const reaches =
		"uri" in pattern
			? accepts(pattern.uri, "/$graphql")
			: accepts(valueAt(pattern, ["operation", "id"]), "graphql");
	return allowsMethod(pattern, "post") && reaches;
}
