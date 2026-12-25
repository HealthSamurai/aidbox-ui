import { isDeadPattern } from "./dead.ts";
import {
	isLiteral,
	isPathReference,
	isPresenceCheck,
	namesRequest,
	requiresPresence,
} from "./pattern.ts";
import { asArray, isObject, type RuleInput } from "./rule-input.ts";
import {
	isBroken,
	matchoNodes,
	policyWays,
	type Way,
	wayPatterns,
} from "./tree.ts";
import type { AccessPolicy, PolicyPath, Severity } from "./types.ts";

/** Request fields that say who the caller is and that a simulated request can carry. */
const CALLER_ROOTS = ["user", "client", "jwt"];

/** How many callers fit the description: one account, a group, or anyone with a token. */
export type Breadth = "one" | "class" | "any";

/** A caller that the conditions of a policy describe instead of a link. */
export interface Caller {
	/** Identity key for simulated requests. */
	key: string;
	/** Request fields of a caller that fits the description. */
	request: Record<string, unknown>;
	label: string;
	breadth: Breadth;
	/** "Client/id" or "User/id" when the description names one by id. */
	subject?: string;
	/** The conditions say who the caller is but not what is requested. */
	unrestricted: boolean;
	/** A SMART v2 token: Aidbox checks each request against its scopes before the policies. */
	scoped: boolean;
}

export interface Callers {
	list: Caller[];
	/** Every way to pass the policy requires a user, a client or a token. */
	required: boolean;
	/** No request passes the policy, so the callers get nothing from it. */
	dead: boolean;
}

export const NO_CALLERS: Callers = { list: [], required: false, dead: false };

const CALLER_KEY = "caller:";
const MAX_CALLERS = 6;
/** Differs from the id of the probe resources, so that "own record" checks do not pass by chance. */
const PROBE_ID = "ap-probe-caller";

/** The simple part of a JSON Schema as a matcho pattern: fixed values and required properties. */
function schemaPattern(schema: unknown): unknown {
	if (!isObject(schema)) return undefined;
	const fixed = schema.constant ?? schema.const ?? asArray(schema.enum)[0];
	if (fixed !== undefined) return fixed;
	const properties = isObject(schema.properties) ? schema.properties : {};
	const names = new Set([
		...asArray(schema.required).map(String),
		...Object.keys(properties),
	]);
	if (names.size === 0) return "present?";
	return Object.fromEntries(
		[...names].map((name) => [
			name,
			schemaPattern(properties[name]) ?? "present?",
		]),
	);
}

interface Identity {
	pattern: Record<string, unknown>;
	required: boolean;
}

/** What the leaves of a way say about the caller, matcho and JSON Schema together. */
function wayIdentity(way: Way): Identity {
	const identity: Identity = { pattern: {}, required: false };
	const add = (root: string, pattern: unknown, required: boolean) => {
		if (pattern === undefined) return;
		identity.pattern[root] ??= pattern;
		identity.required ||= required;
	};
	for (const { pattern } of matchoNodes(way)) {
		for (const root of CALLER_ROOTS) {
			add(root, pattern[root], requiresPresence(pattern[root]));
		}
	}
	for (const { node } of way) {
		const schema =
			node.engine === "json-schema" ? schemaPattern(node.schema) : 0;
		if (!isObject(schema) || !isObject(node.schema)) continue;
		const required = asArray(node.schema.required);
		for (const root of CALLER_ROOTS) {
			add(root, schema[root], required.includes(root));
		}
	}
	return identity;
}

interface Leaf {
	path: string;
	value: unknown;
}

/** Conditions of an identity pattern as dotted paths; `$not` branches are left out. */
function leaves(pattern: unknown, path: string): Leaf[] {
	if (Array.isArray(pattern)) {
		return pattern.flatMap((item) => leaves(item, `${path}[]`));
	}
	if (!isObject(pattern)) return [{ path, value: pattern }];
	const options = pattern.$enum ?? pattern["$one-of"];
	if (options !== undefined) return [{ path, value: asArray(options) }];
	return Object.entries(pattern).flatMap(([key, value]) => {
		if (key === "$contains" || key === "$every") {
			return leaves(value, `${path}[]`);
		}
		return key.startsWith("$") ? [] : leaves(value, `${path}.${key}`);
	});
}

function identityLeaves(pattern: Record<string, unknown>): Leaf[] {
	return Object.entries(pattern).flatMap(([root, value]) =>
		leaves(value, root),
	);
}

const SUBJECT_TYPES: Record<string, string> = {
	"client.id": "Client",
	"user.id": "User",
};
const EMAIL_PATHS = ["user.email", "user.data.email"];

interface OneCaller {
	label: string;
	subject?: string;
}

/** The one account that the description names by id, email or token subject. */
function oneCaller(found: Leaf[]): OneCaller | undefined {
	for (const { path, value } of found) {
		if (!isLiteral(value)) continue;
		const type = SUBJECT_TYPES[path];
		if (type) return { label: `${type}/${value}`, subject: `${type}/${value}` };
		if (EMAIL_PATHS.includes(path)) return { label: `User ${value}` };
		if (path === "jwt.sub") return { label: `Token with sub ${value}` };
	}
	return undefined;
}

/** The description only asks for a user, a client or a token of some issuer. */
function isAnyCaller(found: Leaf[]): boolean {
	return found.every(
		({ path, value }) => isPresenceCheck(value) || path === "jwt.iss",
	);
}

function anyCallerLabel(found: Leaf[]): string {
	const issuer = found.find(({ path }) => path === "jwt.iss")?.value;
	if (isLiteral(issuer)) return `Any token issued by ${issuer}`;
	const roots = new Set(found.map(({ path }) => path.split(/[.[]/)[0]));
	if (roots.size === 1 && roots.has("user")) return "Any signed-in user";
	if (roots.size === 1 && roots.has("client")) return "Any client";
	return "Any caller with a token";
}

function leafText({ path, value }: Leaf): string {
	if (Array.isArray(value)) return `${path} in (${value.join(", ")})`;
	if (isPresenceCheck(value)) return `${path} set`;
	if (typeof value === "string" && value.startsWith("#")) {
		return `${path} matching ${value.slice(1)}`;
	}
	return `${path} = ${value}`;
}

/** A value that satisfies a matcho pattern; undefined where none can be built. */
function instance(pattern: unknown): unknown {
	if (typeof pattern === "string") {
		const unknown =
			pattern === "nil?" || pattern.startsWith("#") || isPathReference(pattern);
		if (unknown) return undefined;
		return isPresenceCheck(pattern) ? PROBE_ID : pattern;
	}
	if (Array.isArray(pattern)) return pattern.map(instance);
	if (!isObject(pattern)) return pattern;
	if ("$contains" in pattern) return [instance(pattern.$contains)];
	if ("$every" in pattern) return [instance(pattern.$every)];
	const options = pattern.$enum ?? pattern["$one-of"];
	if (options !== undefined) return instance(asArray(options)[0]);
	const entries = Object.entries(pattern)
		.filter(([key]) => !key.startsWith("$"))
		.map(([key, value]) => [key, instance(value)] as const)
		.filter(([, value]) => value !== undefined);
	return Object.fromEntries(entries);
}

/** Request fields of a caller that fits the identity pattern. */
function callerRequest(pattern: Record<string, unknown>) {
	const request: Record<string, unknown> = {};
	for (const [root, condition] of Object.entries(pattern)) {
		const value = instance(condition);
		if (root === "jwt") {
			if (isObject(value)) request.jwt = value;
			continue;
		}
		const resourceType = root === "user" ? "User" : "Client";
		const fields = isObject(value) ? value : {};
		request[root] = { id: PROBE_ID, resourceType, ...fields };
	}
	return request;
}

const SCHEMA_KEYWORDS = ["type", "required", "properties"];

/** A JSON Schema whose only conditions are about the user, the client or the token. */
function schemaNamesOnlyCaller(schema: unknown): boolean {
	if (!isObject(schema) || !isObject(schema.properties)) return false;
	const plain = Object.keys(schema).every((key) =>
		SCHEMA_KEYWORDS.includes(key),
	);
	const required = asArray(schema.required).map(String);
	const names = [...required, ...Object.keys(schema.properties)];
	const isCaller = (name: string) => CALLER_ROOTS.includes(name);
	return plain && required.some(isCaller) && names.every(isCaller);
}

/**
 * Where a way says who the caller is without saying what is requested;
 * undefined when it names the request or cannot be read.
 */
export function callerOnlyPath(way: Way): PolicyPath | undefined {
	const [leaf] = way;
	if (way.length === 1 && leaf?.node.engine === "json-schema") {
		return schemaNamesOnlyCaller(leaf.node.schema)
			? [...leaf.path, "schema"]
			: undefined;
	}
	const patterns = wayPatterns(way) ?? [];
	return namesRequest(patterns) ? undefined : patterns[0]?.path;
}

/** The token is a SMART v2 token: atv 2 with a scope. */
function isScopedToken(pattern: Record<string, unknown>): boolean {
	const jwt = isObject(pattern.jwt) ? pattern.jwt : {};
	return String(jwt.atv) === "2" && requiresPresence(jwt.scope);
}

const SCOPED_NOTE = ", limited by SMART scopes";

function toCaller(way: Way, pattern: Record<string, unknown>): Caller {
	const found = identityLeaves(pattern);
	const one = oneCaller(found);
	const breadth = one ? "one" : isAnyCaller(found) ? "any" : "class";
	const request = callerRequest(pattern);
	const scoped = isScopedToken(pattern);
	const label =
		one?.label ??
		(breadth === "any"
			? anyCallerLabel(found)
			: `Callers with ${found.map(leafText).join(", ")}`);
	return {
		key: CALLER_KEY + JSON.stringify(request),
		request,
		label: scoped ? label + SCOPED_NOTE : label,
		breadth,
		...(one?.subject ? { subject: one.subject } : {}),
		unrestricted: callerOnlyPath(way) !== undefined,
		scoped,
	};
}

const SQL_CALLER = /\{\{!?\s*(user|client|jwt)\b/g;

/**
 * The caller that an SQL query looks up. Whom it accepts depends on stored
 * data, so a plain user or client stands for it in simulated requests.
 */
function sqlCaller(way: Way): Caller | undefined {
	const query = way.map(({ node }) => node.sql?.query ?? "").join(" ");
	const roots = new Set(
		[...query.matchAll(SQL_CALLER)].map(([, root]) => root),
	);
	if (roots.size === 0) return undefined;
	const [only] = roots.size === 1 ? roots : [];
	const names: Record<string, string> = { user: "Users", client: "Clients" };
	return {
		key: only === "client" ? "client" : "user",
		request: {},
		label: `${names[only ?? ""] ?? "Callers"} that the SQL query accepts`,
		breadth: "any",
		unrestricted: false,
		scoped: false,
	};
}

/** The caller that one way to pass the policy describes, if it describes any. */
export function wayCaller(way: Way): Caller | undefined {
	const { pattern } = wayIdentity(way);
	return Object.keys(pattern).length > 0 ? toCaller(way, pattern) : undefined;
}

/**
 * Severity of access to data or rights of others: Medium when the way is open
 * only to accounts that a link or a condition names one by one, High for a
 * group of callers or for anyone.
 */
export function severityByCaller({ scope }: RuleInput, way: Way): Severity {
	const linked = scope.subjects.length > 0 && scope.ops.length === 0;
	return linked || wayCaller(way)?.breadth === "one" ? "medium" : "high";
}

/** A way that no request passes, because one of its patterns never matches. */
export function isDeadWay(way: Way): boolean {
	return matchoNodes(way).some(isDeadPattern);
}

/** Every way to pass the policy; each method of matcho-rpc has a pattern of its own. */
function callerWays(policy: AccessPolicy): Way[] {
	const { engine, rpc } = policy;
	if (engine !== "matcho-rpc" || !isObject(rpc)) return policyWays(policy);
	return Object.entries(rpc).map(([method, matcho]) => [
		{ node: { engine: "matcho", matcho }, path: ["rpc", method] },
	]);
}

/**
 * Callers that the conditions of the policy describe, over every way to pass
 * it. Ways that never match are left out, unless the policy has no other: then
 * its callers still say who it was written for, and they are marked as dead.
 */
export function describedCallers(policy: AccessPolicy): Callers {
	const all = callerWays(policy);
	const live = all.filter((way) => !isDeadWay(way));
	const ways = live.length > 0 ? live : all;
	const byKey = new Map<string, Caller>();
	for (const way of ways) {
		const caller = wayCaller(way) ?? sqlCaller(way);
		if (!caller) continue;
		const unrestricted =
			policy.engine !== "matcho-rpc" &&
			(caller.unrestricted || byKey.get(caller.key)?.unrestricted === true);
		byKey.set(caller.key, { ...caller, unrestricted });
	}
	return {
		list: [...byKey.values()].slice(0, MAX_CALLERS),
		required:
			ways.length > 0 &&
			ways.every((way) => wayIdentity(way).required || sqlCaller(way)),
		dead: live.length === 0,
	};
}

/** Described callers of a policy; none for a policy that cannot be evaluated. */
export function policyCallers(policy: AccessPolicy): Callers {
	return isBroken(policy) ? NO_CALLERS : describedCallers(policy);
}

/**
 * Callers worth a simulated request of their own: none when the policy never
 * matches, not a SMART token, whose scope check a simulated request does not
 * run, and not the caller of an SQL query, whom a plain user or client stands for.
 */
export function probeCallers(callers: Callers): Caller[] {
	if (callers.dead) return [];
	return callers.list.filter(
		({ key, scoped }) => key.startsWith(CALLER_KEY) && !scoped,
	);
}

/** Request fields of the caller behind an identity key of `describedCallers`. */
export function callerKeyRequest(
	key: string,
): Record<string, unknown> | undefined {
	return key.startsWith(CALLER_KEY)
		? (JSON.parse(key.slice(CALLER_KEY.length)) as Record<string, unknown>)
		: undefined;
}
