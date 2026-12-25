import { isAlwaysTrue, linkReferences, referenceId } from "./audience.ts";
import { isLiteral, valueAt } from "./pattern.ts";
import {
	asArray,
	finding,
	isObject,
	type RuleInput,
	severityByReach,
} from "./rule-input.ts";
import type { MatchoNode } from "./tree.ts";
import type { Finding, ReviewContext } from "./types.ts";

/** AP003: Operation and User or Client links in one policy are combined with OR. */
export function mixedLink(input: RuleInput): Finding[] {
	const { scope } = input;
	if (scope.role || scope.ops.length === 0 || scope.subjects.length === 0) {
		return [];
	}
	const details = {
		subjects: scope.subjects.join(", "),
		operations: scope.ops.join(", "),
	};
	return [
		finding(input, "AP003", severityByReach(input), ["link"], { details }),
	];
}

/** AP028: a type that Aidbox does not look at without a link or a role. */
export function neverApplied(input: RuleInput): Finding[] {
	const details = { type: String(input.policy.type) };
	return [finding(input, "AP028", "info", ["type"], { details })];
}

function isDead(reference: string, existing: ReviewContext["existing"]) {
	const type = reference.slice(0, reference.indexOf("/"));
	if (type !== "Client" && type !== "User" && type !== "Operation")
		return false;
	const ids = existing[type];
	return ids !== undefined && !ids.includes(referenceId(reference));
}

/**
 * Details of a reference to a user or a client that does not exist. With full
 * access behind it this is more than a leftover: whoever registers that id gets
 * the access.
 */
function missingSubject(reference: string, fullAccess: boolean) {
	const waiting = fullAccess && !reference.startsWith("Operation/");
	return {
		severity: waiting ? ("medium" as const) : ("info" as const),
		details: { reference, grant: waiting ? "full" : "limited" },
	};
}

/** AP015: a link or a role name that points to nothing. */
export function deadReferences(input: RuleInput): Finding[] {
	const { existing } = input.ctx;
	const fullAccess = isAlwaysTrue(input.policy);
	const findings = linkReferences(input.policy).flatMap((reference, index) => {
		if (!isDead(reference, existing)) return [];
		const { severity, details } = missingSubject(reference, fullAccess);
		return [finding(input, "AP015", severity, ["link", index], { details })];
	});
	const { role } = input.scope;
	if (role && existing.roleNames && !existing.roleNames.includes(role)) {
		const details = { roleName: role };
		findings.push(finding(input, "AP015", "info", ["roleName"], { details }));
	}
	return findings;
}

const SUBJECT_CONDITIONS = [
	{ type: "Client", keys: ["client", "id"] },
	{ type: "User", keys: ["user", "id"] },
];

/** AP015: a condition on the id of a user or a client that does not exist. */
export function deadCallers(input: RuleInput, nodes: MatchoNode[]): Finding[] {
	return nodes.flatMap(({ pattern, path }) =>
		SUBJECT_CONDITIONS.flatMap(({ type, keys }) => {
			const id = valueAt(pattern, keys);
			const reference = `${type}/${id}`;
			if (!isLiteral(id) || !isDead(reference, input.ctx.existing)) return [];
			const fullAccess = input.callers.list.some(
				(caller) => caller.subject === reference && caller.unrestricted,
			);
			const { severity, details } = missingSubject(reference, fullAccess);
			const at = [...path, ...keys];
			return [finding(input, "AP015", severity, at, { details })];
		}),
	);
}

/**
 * AP026: a link that was saved through the Aidbox format API in the FHIR form.
 * Aidbox stores a resolved link as an id and a resource type; a bare
 * `reference` is kept as written and matches no caller, so the policy applies
 * to nobody. Verified on Aidbox.
 */
export function unresolvedLinks(input: RuleInput): Finding[] {
	return storedLinks(input).flatMap((link, index) => {
		if (!isUnresolved(link)) return [];
		const details = { reference: String(link.reference) };
		return [finding(input, "AP026", "info", ["link", index], { details })];
	});
}

function storedLinks(input: RuleInput): unknown[] {
	return asArray(input.ctx.rawLinks?.[input.policy.id]);
}

function isUnresolved(link: unknown): link is Record<string, unknown> {
	return isObject(link) && "reference" in link && !("id" in link);
}

/** The role, every link or every caller that the conditions name does not exist. */
export function appliesToNobody(input: RuleInput): boolean {
	const { existing } = input.ctx;
	const { role } = input.scope;
	if (role) return existing.roleNames?.includes(role) === false;
	const allDead = (references: (string | undefined)[]) =>
		references.length > 0 &&
		references.every((reference) => reference && isDead(reference, existing));
	const { list, required } = input.callers;
	const stored = storedLinks(input);
	return (
		allDead(linkReferences(input.policy)) ||
		(required && allDead(list.map(({ subject }) => subject))) ||
		(stored.length > 0 && stored.every(isUnresolved))
	);
}
