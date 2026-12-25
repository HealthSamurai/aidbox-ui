import { onlyOperations, type PolicyScope } from "./audience.ts";
import { severityByCaller } from "./callers.ts";
import { acceptsSearchUri, opensAnySearch } from "./matcho.ts";
import { allAccept, hasKey, requiresPresence, valueAt } from "./pattern.ts";
import { finding, type RuleInput, settingFlag } from "./rule-input.ts";
import { operationAllows } from "./targets.ts";
import { type MatchoNode, matchoNodes, type Way } from "./tree.ts";
import type { Finding, ReviewContext } from "./types.ts";

/** The first release that checks the search inside a conditional request. */
const CHECKED_SINCE = 2612;

/** Aidbox asks whether the caller may search before it answers a conditional create. */
function checksInnerSearch({ settings, version = "" }: ReviewContext): boolean {
	const release = Number(/^\d{4}/.exec(version)?.[0]);
	const recent = version.startsWith("edge") || release >= CHECKED_SINCE;
	const setting = settings["fhir.search.authorize-inline-requests"];
	return recent && settingFlag(setting) === true;
}

function allows(scope: PolicyScope, nodes: MatchoNode[], method: string) {
	return (
		allAccept(nodes, ["request-method"], method) &&
		operationAllows(scope, nodes, method)
	);
}

/** A create has no id in its address, so a pattern that requires one refuses it. */
function requiresId(nodes: MatchoNode[]): boolean {
	return nodes.some(({ pattern }) =>
		requiresPresence(valueAt(pattern, ["params", "resource/id"])),
	);
}

/** The way lets the caller create a resource of a type that it may not search. */
function createsWithoutSearch(
	scope: PolicyScope,
	nodes: MatchoNode[],
): boolean {
	if (!allows(scope, nodes, "post") || requiresId(nodes)) return false;
	if (opensAnySearch(scope, nodes)) return false;
	if (hasKey(nodes, "uri")) return acceptsSearchUri(nodes, "");
	return onlyOperations(scope) !== undefined || hasKey(nodes, "operation");
}

const HEADER = ["headers", "if-none-exist"];
const SAMPLE_QUERY = "identifier=ap-probe";

/** Forms of a conditional create that the way does not refuse. */
function acceptedForms(way: Way, nodes: MatchoNode[]): string[] {
	const unread = way
		.map(({ node }) => `${node.sql?.query} ${JSON.stringify(node.schema)}`)
		.join(" ");
	const headerRefused =
		nodes.some(({ pattern }) => valueAt(pattern, HEADER) === "nil?") ||
		/if-none-exist/i.test(unread);
	const queryRefused =
		!allAccept(nodes, ["query-string"], SAMPLE_QUERY) ||
		unread.includes("query-string");
	return [
		...(headerRefused ? [] : ["header"]),
		...(queryRefused ? [] : ["query"]),
	];
}

/**
 * AP029: a create that carries a search condition returns the stored record
 * that matches it. The operation is still FhirCreate, so a caller who may only
 * create also reads. Verified on Aidbox 2611.2 and on a build of 2612.
 */
export function createReturnsMatch(input: RuleInput, way: Way): Finding[] {
	const nodes = matchoNodes(way);
	const open =
		!checksInnerSearch(input.ctx) && createsWithoutSearch(input.scope, nodes);
	const forms = open ? acceptedForms(way, nodes) : [];
	if (forms.length === 0) return [];
	const named = ({ pattern }: MatchoNode) =>
		"operation" in pattern || "uri" in pattern;
	const at = nodes.find(named) ?? nodes[0];
	const details = { forms: forms.join("+") };
	const severity = severityByCaller(input, way);
	return [finding(input, "AP029", severity, at?.path ?? [], { details })];
}
