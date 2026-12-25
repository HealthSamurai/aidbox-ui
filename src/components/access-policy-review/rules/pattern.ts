import { asArray, isObject } from "./rule-input.ts";
import type { MatchoNode } from "./tree.ts";
import type { PolicyPath } from "./types.ts";

type Visit = (value: unknown, path: PolicyPath) => void;

/** Call `visit` for every value of a matcho pattern, the pattern itself included. */
export function walk(value: unknown, path: PolicyPath, visit: Visit): void {
	visit(value, path);
	if (Array.isArray(value)) {
		value.forEach((item, index) => walk(item, [...path, index], visit));
	} else if (isObject(value)) {
		for (const [key, child] of Object.entries(value)) {
			walk(child, [...path, key], visit);
		}
	}
}

export function valueAt(pattern: unknown, keys: string[]): unknown {
	let value = pattern;
	for (const key of keys) value = isObject(value) ? value[key] : undefined;
	return value;
}

export function isPathReference(value: unknown): value is string {
	return typeof value === "string" && value.startsWith(".");
}

/** `present?` and `not-blank?`: any value passes. */
export function isPresenceCheck(value: unknown): boolean {
	return value === "present?" || value === "not-blank?";
}

/** A plain value: not a regex, a `.path` or a predicate such as `present?`. */
export function isLiteral(value: unknown): value is string {
	return typeof value === "string" && !/^[#.]|\?$/.test(value);
}

/** The pattern requires a value: something other than `nil?` or a `.path`, outside `$not`. */
export function requiresPresence(pattern: unknown): boolean {
	if (pattern == null) return false;
	if (Array.isArray(pattern)) return pattern.some(requiresPresence);
	if (!isObject(pattern))
		return pattern !== "nil?" && !isPathReference(pattern);
	return Object.entries(pattern).some(
		([key, value]) => key !== "$not" && requiresPresence(value),
	);
}

export function isValidRegex(body: string): boolean {
	try {
		new RegExp(body);
		return true;
	} catch {
		return false;
	}
}

function stringAccepts(pattern: string, value: string): boolean {
	if (isPresenceCheck(pattern) || pattern.startsWith(".")) return true;
	if (!pattern.startsWith("#")) return pattern === value;
	const body = pattern.slice(1);
	return isValidRegex(body) && new RegExp(body).test(value);
}

/**
 * A matcho string, regex (`#...`), `$enum`, `$one-of` or `$not` pattern accepts
 * the value. A `.path` is taken as accepting: its value is not known here.
 */
export function accepts(pattern: unknown, value: string): boolean {
	if (typeof pattern === "string") return stringAccepts(pattern, value);
	if (!isObject(pattern)) return false;
	if ("$not" in pattern) return !accepts(pattern.$not, value);
	const options = [...asArray(pattern.$enum), ...asArray(pattern["$one-of"])];
	return options.some((option) => accepts(option, value));
}

export function hasKey(nodes: MatchoNode[], key: string): boolean {
	return nodes.some(({ pattern }) => key in pattern);
}

/** Every pattern that has a condition at `keys` accepts the value. */
export function allAccept(
	nodes: MatchoNode[],
	keys: string[],
	value: string,
): boolean {
	return nodes.every(({ pattern }) => {
		const condition = valueAt(pattern, keys);
		return condition === undefined || accepts(condition, value);
	});
}

/** The pattern names a resource type somewhere in `params`. */
export function namesType({ pattern }: MatchoNode): boolean {
	let found = false;
	walk(pattern.params, [], (_value, path) => {
		if (path.at(-1) === "resource/type") found = true;
	});
	return found;
}

/** The pattern names a URI or a resource type. */
export function namesResource(node: MatchoNode): boolean {
	return "uri" in node.pattern || namesType(node);
}

/**
 * The patterns say what is requested: an operation, a URI, a resource type,
 * or an internal call that Aidbox marks in extra-data.
 */
export function namesRequest(nodes: MatchoNode[]): boolean {
	return (
		hasKey(nodes, "operation") ||
		nodes.some(namesResource) ||
		nodes.some((node) => requiresPresence(node.pattern["extra-data"]))
	);
}

/** String patterns of `uri` with their paths inside the node. */
export function uriPatterns(
	node: MatchoNode,
): { pattern: string; path: PolicyPath }[] {
	const found: { pattern: string; path: PolicyPath }[] = [];
	walk(node.pattern.uri, [...node.path, "uri"], (value, path) => {
		if (typeof value === "string") found.push({ pattern: value, path });
	});
	return found;
}
