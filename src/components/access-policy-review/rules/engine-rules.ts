import { isAlwaysTrue } from "./audience.ts";
import { severityByCaller } from "./callers.ts";
import { namesRequest, requiresPresence } from "./pattern.ts";
import {
	asArray,
	finding,
	isObject,
	type RuleInput,
	severityByReach,
} from "./rule-input.ts";
import {
	isBroken,
	type MatchoNode,
	matchoNodes,
	type NodeAt,
	type Way,
} from "./tree.ts";
import type { Finding, PolicyPath } from "./types.ts";

/** Request fields that say who sends the request. */
export const IDENTITY_ROOTS = ["user", "client", "jwt", "role"];

/** AP016: the policy or a branch cannot be evaluated and never grants access. */
export function brokenNodes(input: RuleInput, nodes: NodeAt[]): Finding[] {
	return nodes
		.filter(({ node }) => isBroken(node))
		.map(({ node, path }) => {
			const atEngine = path.length === 0 && node.engine !== undefined;
			return finding(input, "AP016", "info", atEngine ? ["engine"] : path);
		});
}

/** AP017: a request value is inserted into SQL as an identifier. */
export function rawSqlParams(input: RuleInput, nodes: NodeAt[]): Finding[] {
	return nodes
		.filter(
			({ node }) => node.engine === "sql" && node.sql?.query?.includes("{{!"),
		)
		.map(({ path }) =>
			finding(input, "AP017", "medium", [...path, "sql", "query"]),
		);
}

/** Request fields that say what is requested, as an SQL policy refers to them. */
const SQL_REQUEST_FIELDS =
	/\{\{!?\s*(uri|request-method|operation|params\.resource\/type|resource|body)\b/;

/**
 * AP025: an SQL policy that checks who the caller is but not what is requested,
 * so whoever passes the query is allowed every request.
 */
export function sqlWithoutRequest(input: RuleInput, ways: Way[]): Finding[] {
	if (input.scope.ops.length > 0) return [];
	return ways.flatMap((way) => {
		const sql = way.find(({ node }) => node.engine === "sql");
		const query = sql?.node.sql?.query ?? "";
		const restricted =
			SQL_REQUEST_FIELDS.test(query) || namesRequest(matchoNodes(way));
		if (!sql || restricted || isAlwaysTrue(sql.node)) return [];
		return [
			finding(input, "AP025", severityByCaller(input, way), [
				...sql.path,
				"sql",
				"query",
			]),
		];
	});
}

/**
 * AP020: a condition on the raw query string, which percent-encoding gets around.
 * `nil?` refuses any query string, so it is not reported.
 */
export function rawQueryString(
	input: RuleInput,
	nodes: NodeAt[],
	patterns: MatchoNode[],
): Finding[] {
	const inMatcho = patterns
		.filter(({ pattern }) => (pattern["query-string"] ?? "nil?") !== "nil?")
		.map(({ path }) =>
			finding(input, "AP020", "medium", [...path, "query-string"]),
		);
	const inSql = nodes
		.filter(({ node }) => /\{\{!?\s*query-string/.test(node.sql?.query ?? ""))
		.map(({ path }) =>
			finding(input, "AP020", "medium", [...path, "sql", "query"]),
		);
	return [...inMatcho, ...inSql];
}

/** Headers that a pattern trusts: `nil?` refuses a header and trusts nothing. */
function trustedHeaderNames(pattern: Record<string, unknown>): string[] {
	const headers = isObject(pattern.headers) ? pattern.headers : {};
	return Object.keys(headers).filter((name) => headers[name] !== "nil?");
}

/** AP022: a condition on the value of a request header, which the caller sets. */
export function trustedHeaders(
	input: RuleInput,
	nodes: NodeAt[],
	patterns: MatchoNode[],
): Finding[] {
	const inMatcho = patterns.flatMap(({ pattern, path }) => {
		const names = trustedHeaderNames(pattern);
		if (names.length === 0) return [];
		const details = { headers: names.join(", ") };
		return [
			finding(input, "AP022", "medium", [...path, "headers"], { details }),
		];
	});
	const inSql = nodes.flatMap(({ node, path }) => {
		const uses = (node.sql?.query ?? "").match(/\{\{!?\s*headers\.[\w-]+/g);
		if (!uses) return [];
		const names = uses.map((use) => use.slice(use.indexOf(".") + 1));
		const details = { headers: [...new Set(names)].join(", ") };
		const at = [...path, "sql", "query"];
		return [finding(input, "AP022", "medium", at, { details })];
	});
	return [...inMatcho, ...inSql];
}

const RPC_ENGINES = ["allow-rpc", "matcho-rpc"];

/** The pattern of an RPC method requires a user, a client or a token. */
function asksForCaller(rule: unknown): boolean {
	return (
		isObject(rule) &&
		IDENTITY_ROOTS.some((root) => requiresPresence(rule[root]))
	);
}

/** AP021: RPC methods of a policy that anonymous requests can reach. */
export function publicRpc(input: RuleInput): Finding[] {
	const { policy, scope } = input;
	const reachable = scope.public && (scope.anyOp || scope.ops.includes("rpc"));
	if (!reachable || !RPC_ENGINES.includes(policy.engine ?? "")) return [];
	const methods = Object.entries(isObject(policy.rpc) ? policy.rpc : {})
		.filter(([, rule]) => Boolean(rule) && !asksForCaller(rule))
		.map(([method]) => method);
	if (methods.length === 0) return [];
	const conditional = policy.engine === "matcho-rpc";
	const details = {
		methods: methods.join(", "),
		rpcNote: conditional ? " The pattern of each method was not analyzed." : "",
	};
	const severity = conditional ? "medium" : "high";
	return [finding(input, "AP021", severity, ["rpc"], { details })];
}

interface OptionalProperty {
	path: PolicyPath;
	names: string[];
}

/** The topmost property on the way down from `name` that is not required. */
function firstOptional(
	schema: Record<string, unknown>,
	name: string,
	path: PolicyPath,
	names: string[],
): OptionalProperty | undefined {
	const property = isObject(schema.properties) ? schema.properties[name] : null;
	if (!isObject(property) || Object.keys(property).length === 0) {
		return undefined;
	}
	const here = { path: [...path, "properties", name], names: [...names, name] };
	if (!asArray(schema.required).includes(name)) return here;
	const children = isObject(property.properties) ? property.properties : {};
	for (const child of Object.keys(children)) {
		const found = firstOptional(property, child, here.path, here.names);
		if (found) return found;
	}
	return undefined;
}

/** AP009: JSON Schema checks the user or the client but does not require them. */
export function schemaWithoutRequired(
	input: RuleInput,
	nodes: NodeAt[],
): Finding[] {
	return nodes.flatMap(({ node, path }) => {
		const schema = node.schema;
		if (node.engine !== "json-schema" || !isObject(schema)) return [];
		return IDENTITY_ROOTS.flatMap((root) => {
			const found = firstOptional(schema, root, [...path, "schema"], []);
			if (!found) return [];
			const details = { path: found.names.join(".") };
			return [
				finding(input, "AP009", severityByReach(input), found.path, {
					details,
				}),
			];
		});
	});
}
