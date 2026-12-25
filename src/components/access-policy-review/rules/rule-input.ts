import type { PolicyScope } from "./audience.ts";
import type { Callers } from "./callers.ts";
import type {
	AccessPolicy,
	Audience,
	Finding,
	PolicyPath,
	ProbeResults,
	ReviewContext,
	Severity,
} from "./types.ts";

/** Everything a rule needs to know about one policy. */
export interface RuleInput {
	policy: AccessPolicy;
	scope: PolicyScope;
	audience: Audience[];
	ctx: ReviewContext;
	/** Callers that the conditions describe instead of a link. */
	callers: Callers;
	/** Undefined when simulated requests did not run for this policy. */
	probes?: ProbeResults | undefined;
}

export function finding(
	input: RuleInput,
	ruleId: string,
	severity: Severity,
	path: PolicyPath,
	extra: Partial<Pick<Finding, "details" | "probe" | "audience">> = {},
): Finding {
	return {
		ruleId,
		severity,
		policyId: input.policy.id,
		path,
		audience: input.audience,
		...extra,
	};
}

/** The conditions limit the policy to named callers: one account or a group. */
export function namesCallers({ list, required }: Callers): boolean {
	return required && list.every((caller) => caller.breadth !== "any");
}

/** The policy is open only to accounts that a link or a condition names one by one. */
export function namesAccounts({ scope, callers }: RuleInput): boolean {
	const linked = scope.subjects.length > 0 && scope.ops.length === 0;
	const described =
		callers.required && callers.list.every(({ breadth }) => breadth === "one");
	return linked || (!scope.role && described);
}

/**
 * High for a policy that anonymous requests or any signed-in caller can reach,
 * Medium for one that is limited by a link, a role or its conditions.
 */
export function severityByReach(input: RuleInput): Severity {
	return input.scope.public && !namesCallers(input.callers) ? "high" : "medium";
}

/** A boolean setting: `true` from a preset, a string from an environment variable. */
export function settingFlag(value: unknown): boolean | undefined {
	const text = String(value).trim().toLowerCase();
	if (text === "true") return true;
	return text === "false" ? false : undefined;
}

export function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function asArray(value: unknown): unknown[] {
	return Array.isArray(value) ? value : [];
}
