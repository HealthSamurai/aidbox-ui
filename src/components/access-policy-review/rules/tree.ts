import { isObject } from "./rule-input.ts";
import type { PolicyNode, PolicyPath } from "./types.ts";

export interface NodeAt {
	node: PolicyNode;
	path: PolicyPath;
	/** Index of the option, when the whole matcho pattern is a `$one-of`. */
	alternative?: number;
}

export interface MatchoNode {
	pattern: Record<string, unknown>;
	/** Path to the pattern inside the policy. */
	path: PolicyPath;
}

/** Engines Aidbox knows but the rules do not look into. */
export const UNANALYZED_ENGINES = [
	"allow-rpc",
	"matcho-rpc",
	"signed-rpc",
	"smart-on-fhir",
];

const KNOWN_ENGINES = [
	"allow",
	"matcho",
	"sql",
	"json-schema",
	"complex",
	...UNANALYZED_ENGINES,
];

function isBrokenComplex(node: PolicyNode): boolean {
	const hasAnd = Boolean(node.and?.length);
	const hasOr = Boolean(node.or?.length);
	return hasAnd === hasOr;
}

/** Aidbox cannot evaluate the node, so it never grants access. */
export function isBroken(node: PolicyNode): boolean {
	if (!node.engine || !KNOWN_ENGINES.includes(node.engine)) return true;
	if (node.engine === "complex") return isBrokenComplex(node);
	if (node.engine === "matcho") return node.matcho == null;
	if (node.engine === "json-schema") return node.schema == null;
	if (node.engine === "sql") return !node.sql?.query;
	return false;
}

function branches(node: PolicyNode, path: PolicyPath): NodeAt[] {
	if (node.engine !== "complex" || isBroken(node)) return [];
	const key = node.and?.length ? "and" : "or";
	return (node[key] ?? []).flatMap((child, index) =>
		policyNodes(child, [...path, key, index]),
	);
}

/** The policy and the branches of complex policies; broken nodes have no branches. */
export function policyNodes(node: PolicyNode, path: PolicyPath = []): NodeAt[] {
	return [{ node, path }, ...branches(node, path)];
}

/** Leaves that must all pass together: one way to satisfy the policy. */
export type Way = NodeAt[];

const MAX_WAYS = 64;

function joinWays(ways: Way[], more: Way[]): Way[] {
	return ways
		.flatMap((way) => more.map((extra) => [...way, ...extra]))
		.slice(0, MAX_WAYS);
}

/** Options of a `$one-of` that is the whole pattern: Aidbox reads each as a pattern of its own. */
function topAlternatives(node: PolicyNode): unknown[] | undefined {
	if (node.engine !== "matcho" || !isObject(node.matcho)) return undefined;
	const options = node.matcho["$one-of"];
	return Array.isArray(options) ? options : undefined;
}

function leafWays(node: PolicyNode, path: PolicyPath): Way[] {
	const options = topAlternatives(node);
	if (!options) return [[{ node, path }]];
	return options
		.map((_option, alternative) => [{ node, path, alternative }])
		.slice(0, MAX_WAYS);
}

/** Every way to satisfy the policy: `or` and a top-level `$one-of` add ways, `and` joins them. */
export function policyWays(node: PolicyNode, path: PolicyPath = []): Way[] {
	if (isBroken(node)) return [];
	if (node.engine !== "complex") return leafWays(node, path);
	const key = node.and?.length ? "and" : "or";
	const children = (node[key] ?? []).map((child, index) =>
		policyWays(child, [...path, key, index]),
	);
	if (key === "or") return children.flat().slice(0, MAX_WAYS);
	return children.reduce(joinWays, [[]]);
}

/** The matcho patterns of a way; undefined if a leaf the rules cannot read may add conditions. */
export function wayPatterns(way: Way): MatchoNode[] | undefined {
	const readable = way.every(({ node }) =>
		["matcho", "allow"].includes(node.engine ?? ""),
	);
	return readable ? matchoNodes(way) : undefined;
}

/** Matcho patterns as written, a top-level `$one-of` not split into its options. */
export function rawMatchoNodes(nodes: NodeAt[]): MatchoNode[] {
	return nodes.flatMap(({ node, path }) =>
		node.engine === "matcho" && isObject(node.matcho)
			? [{ pattern: node.matcho, path: [...path, "matcho"] }]
			: [],
	);
}

/** Matcho patterns as Aidbox evaluates them: each option of a top-level `$one-of` is a pattern. */
export function matchoNodes(nodes: NodeAt[]): MatchoNode[] {
	return nodes.flatMap(({ node, path, alternative }) => {
		const options = topAlternatives(node);
		if (!options) return rawMatchoNodes([{ node, path }]);
		return options.flatMap((pattern, index) => {
			const chosen = alternative === undefined || alternative === index;
			const at = [...path, "matcho", "$one-of", index];
			return chosen && isObject(pattern) ? [{ pattern, path: at }] : [];
		});
	});
}
