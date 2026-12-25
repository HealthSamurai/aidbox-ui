import { walk } from "./pattern.ts";
import { finding, type RuleInput } from "./rule-input.ts";
import type { MatchoNode } from "./tree.ts";
import type { Finding, PolicyPath } from "./types.ts";

/** Fields of the request that Aidbox passes to a policy; verified on Aidbox and with its docs. */
const REQUEST_FIELDS = [
	"uri",
	"request-method",
	"params",
	"body",
	"resource",
	"user",
	"client",
	"jwt",
	"role",
	"headers",
	"operation",
	"query-string",
	"extra-data",
	"scheme",
	"remote-addr",
	"server-name",
	"server-port",
	"content-type",
	"content-length",
	"character-encoding",
	"protocol",
	"cookies",
	"form-params",
	"route-params",
	"session",
	"trace",
];

const OPERATORS = [
	"$enum",
	"$one-of",
	"$contains",
	"$every",
	"$not",
	"$reference",
];

/** Operator names that are read as field names when the `$` is missing. */
const BARE_OPERATORS = ["enum", "one-of", "contains", "every", "not", "or"];

/** Request fields that hold a resource, where any key can be a real field name. */
const CONTENT_FIELDS = ["resource", "body"];

/** A string that is meant as a regex but lacks the leading `#`, so it is compared literally. */
function looksLikeRegex(value: unknown): boolean {
	return (
		typeof value === "string" &&
		!value.startsWith("#") &&
		/^\^|\.[*+]|\[\^/.test(value)
	);
}

interface DeadCondition {
	path: PolicyPath;
	reason: string;
	/** Inside a list of options: only this option never matches. */
	optional: boolean;
}

function keyProblem(key: string, depth: number, inContent: boolean) {
	if (key.startsWith("$")) {
		return OPERATORS.includes(key)
			? undefined
			: `${key} is not a Matcho operator, so it is read as a field name`;
	}
	if (inContent) return undefined;
	if (depth === 0 && !REQUEST_FIELDS.includes(key)) {
		return `the request has no field ${key}`;
	}
	return depth > 0 && BARE_OPERATORS.includes(key)
		? `${key} is read as a field name; the operator is $${key}`
		: undefined;
}

/** Conditions that no request satisfies; verified on Aidbox with /auth/test-policy. */
function deadConditions(node: MatchoNode): DeadCondition[] {
	const found: DeadCondition[] = [];
	const base = node.path.length;
	// The pattern itself is one option of a `$one-of` that is the whole pattern.
	const isOption = node.path.at(-2) === "$one-of";
	walk(node.pattern, node.path, (value, path) => {
		const keys = path.slice(base);
		if (keys.includes("$not")) return;
		const inContent = CONTENT_FIELDS.includes(String(keys[0]));
		const optional =
			isOption || keys.some((key) => key === "$one-of" || key === "$enum");
		const key = keys.at(-1);
		const problem =
			typeof key === "string"
				? keyProblem(key, keys.length - 1, inContent)
				: undefined;
		if (problem) found.push({ path, reason: problem, optional });
		if (!inContent && looksLikeRegex(value)) {
			const reason = `"${value}" has no leading #, so it is compared as plain text`;
			found.push({ path, reason, optional });
		}
	});
	return found;
}

/** No request satisfies the pattern. */
export function isDeadPattern(node: MatchoNode): boolean {
	return deadConditions(node).some((condition) => !condition.optional);
}

/** AP023: a condition that never matches, by a misspelt operator, field or regex. */
export function neverMatches(input: RuleInput, node: MatchoNode): Finding[] {
	return deadConditions(node).map(({ path, reason, optional }) => {
		const details = { reason, scope: optional ? "option" : "policy" };
		return finding(input, "AP023", "info", path, { details });
	});
}
