import { onlyOperations, type PolicyScope } from "./audience.ts";
import { severityByCaller } from "./callers.ts";
import {
	accepts,
	allAccept,
	hasKey,
	isPresenceCheck,
	uriPatterns,
	valueAt,
	walk,
} from "./pattern.ts";
import { finding, isObject, type RuleInput } from "./rule-input.ts";
import { operationAllows } from "./targets.ts";
import { type MatchoNode, matchoNodes, type Way } from "./tree.ts";
import type { Finding, PolicyPath } from "./types.ts";

const UPDATE_METHODS = ["put", "patch"];

/** Request fields that hold what the caller sends. */
const CONTENT_ROOTS = ["resource", "body"];
const SQL_CONTENT = /\{\{!?\s*(resource|body)\b/;
/** Request fields that say which stored record the request is about. */
const SQL_RECORD = /\{\{!?\s*(params\.resource\/id|route-params|uri)\b/;

/** The value is a condition on the content; the resource type only repeats the URL. */
function isContentCheck(value: unknown, path: PolicyPath): boolean {
	const isLeaf = !isObject(value) && !Array.isArray(value);
	const says = value != null && value !== "nil?";
	return isLeaf && says && path.at(-1) !== "resourceType";
}

/** Where the way checks the content that the caller sends. */
function contentPath(way: Way, nodes: MatchoNode[]): PolicyPath | undefined {
	for (const { pattern, path } of nodes) {
		for (const root of CONTENT_ROOTS) {
			let checked = false;
			walk(pattern[root], [root], (value, at) => {
				checked ||= isContentCheck(value, at);
			});
			if (checked) return [...path, root];
		}
	}
	const sql = way.find(({ node }) => SQL_CONTENT.test(node.sql?.query ?? ""));
	return sql && [...sql.path, "sql", "query"];
}

/** The way says which stored record it is about: by its id, by a fixed URI or in SQL. */
function checksRecord(way: Way, nodes: MatchoNode[]): boolean {
	const fixed = ({ pattern }: MatchoNode) => {
		const id = valueAt(pattern, ["params", "resource/id"]);
		const { uri } = pattern;
		return (
			(id !== undefined && !isPresenceCheck(id)) ||
			(typeof uri === "string" && !uri.startsWith("#") && !isPresenceCheck(uri))
		);
	};
	return (
		nodes.some(fixed) ||
		way.some(({ node }) => SQL_RECORD.test(node.sql?.query ?? ""))
	);
}

/** The URI patterns accept the URI of one resource; asked when no method is named. */
function acceptsInstance(nodes: MatchoNode[]): boolean {
	const uris = nodes.flatMap(uriPatterns);
	const types = uris.flatMap(
		({ pattern }) => pattern.match(/[A-Z][A-Za-z]+/g) ?? [],
	);
	return ["Patient", ...types]
		.flatMap((type) => [`/fhir/${type}/ap-probe`, `/${type}/ap-probe`])
		.some((uri) =>
			nodes.every(
				({ pattern }) => !("uri" in pattern) || accepts(pattern.uri, uri),
			),
		);
}

/** The way lets the caller change a stored resource. */
function allowsUpdate(scope: PolicyScope, nodes: MatchoNode[]): boolean {
	if (nodes.length === 0) return false;
	const allowed = UPDATE_METHODS.some(
		(method) =>
			allAccept(nodes, ["request-method"], method) &&
			operationAllows(scope, nodes, method),
	);
	const named =
		onlyOperations(scope) !== undefined ||
		hasKey(nodes, "request-method") ||
		hasKey(nodes, "operation");
	return allowed && (named || acceptsInstance(nodes));
}

/**
 * AP027: an update is allowed by the content that the caller sends, while the
 * stored record that it replaces is not checked. The id in the content does not
 * help: Aidbox takes the id from the URL. Verified on Aidbox.
 */
export function updateWithoutRecord(input: RuleInput, way: Way): Finding[] {
	const nodes = matchoNodes(way);
	const at = contentPath(way, nodes);
	if (!at || !allowsUpdate(input.scope, nodes) || checksRecord(way, nodes)) {
		return [];
	}
	return [finding(input, "AP027", severityByCaller(input, way), at)];
}
