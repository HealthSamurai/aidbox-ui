import type { Caller, Callers } from "./callers.ts";
import type {
	AccessPolicy,
	Audience,
	PolicyNode,
	PolicyPath,
} from "./types.ts";

export interface PolicyScope {
	role: string | undefined;
	/** Ids of the linked operations; `rpc` for a policy of type rpc. */
	ops: string[];
	/** Linked users and clients as "User/id" and "Client/id". */
	subjects: string[];
	/** Anonymous requests can reach the policy. */
	public: boolean;
	/** The policy is not limited to linked operations. */
	anyOp: boolean;
}

export function linkReferences(policy: AccessPolicy): string[] {
	return (policy.link ?? []).map(
		(link) => link.reference ?? `${link.resourceType}/${link.id}`,
	);
}

export function referenceId(reference: string): string {
	return reference.slice(reference.indexOf("/") + 1);
}

/** The `type` that decides when the policy applies: only without a link and a role. */
function effectiveType(policy: AccessPolicy): string | undefined {
	const linked = policy.roleName || linkReferences(policy).length > 0;
	return linked ? undefined : policy.type;
}

/** Aidbox never looks at a policy of any type but rpc without a link and a role. */
export function isNeverApplied(policy: AccessPolicy): boolean {
	const type = effectiveType(policy);
	return Boolean(type) && type !== "rpc";
}

/** Who can reach the policy, from `link`, `roleName` and `type`. */
export function policyScope(policy: AccessPolicy): PolicyScope {
	const refs = linkReferences(policy);
	const linkedOps = refs
		.filter((ref) => ref.startsWith("Operation/"))
		.map(referenceId);
	const ops = effectiveType(policy) === "rpc" ? ["rpc"] : linkedOps;
	const subjects = refs.filter((ref) => !ref.startsWith("Operation/"));
	const role = policy.roleName || undefined;
	return {
		role,
		ops,
		subjects,
		public: !role && (refs.length === 0 || ops.length > 0),
		anyOp: refs.length === 0 && ops.length === 0,
	};
}

/** The operations of a policy that applies to nothing else; undefined when it does. */
export function onlyOperations({
	ops,
	subjects,
}: PolicyScope): string[] | undefined {
	return ops.length > 0 && subjects.length === 0 ? ops : undefined;
}

function subjectAudience(reference: string): Audience {
	const kind = reference.startsWith("Client/") ? "client" : "user";
	return { kind, id: referenceId(reference) };
}

/** Identity key of a linked user or client in the results of simulated requests. */
export function subjectIdentity(reference: string): string {
	const key = reference.startsWith("Client/") ? "client-id" : "user-id";
	return `${key}:${referenceId(reference)}`;
}

/** One entry of "applies to" with the identity that stands for it in simulated requests. */
export interface AudienceIdentity {
	audience: Audience;
	identity: string;
}

function callerAudience(
	{ subject, label, key }: Caller,
	ops: string[],
): AudienceIdentity {
	const on = ops.length > 0 ? { on: ops } : {};
	const audience: Audience = subject
		? subjectAudience(subject)
		: { kind: "caller", text: label, ...on };
	return { audience, identity: key };
}

/** Callers that no link names: those the conditions require, or everyone. */
function unlinkedCallers(
	scope: PolicyScope,
	callers: Callers,
): AudienceIdentity[] {
	if (callers.required) {
		return callers.list
			.filter(({ subject }) => !scope.subjects.includes(subject ?? ""))
			.map((caller) => callerAudience(caller, scope.ops));
	}
	const everyone: Audience[] = scope.anyOp
		? [{ kind: "everyone" }]
		: scope.ops.map((id) => ({ kind: "operation", id }));
	return everyone.map((audience) => ({ audience, identity: "anon" }));
}

/**
 * Who the policy applies to: the role or the linked users and clients. Through
 * a linked operation, or without links, it applies to the callers that its
 * conditions require, or else to everyone.
 */
export function audienceIdentities(
	scope: PolicyScope,
	callers: Callers,
): AudienceIdentity[] {
	if (scope.role) {
		return [{ audience: { kind: "role", name: scope.role }, identity: "user" }];
	}
	return [
		...(scope.public ? unlinkedCallers(scope, callers) : []),
		...scope.subjects.map((reference) => ({
			audience: subjectAudience(reference),
			identity: subjectIdentity(reference),
		})),
	];
}

export function policyAudience(
	scope: PolicyScope,
	callers: Callers,
): Audience[] {
	return audienceIdentities(scope, callers).map(({ audience }) => audience);
}

export function isSystemPolicy(policy: AccessPolicy): boolean {
	return policy._source === "code";
}

function isSelectTrue(query: string | undefined): boolean {
	const normalized = (query ?? "").trim().replace(/;+$/, "").trim();
	return normalized.toLowerCase() === "select true";
}

/** The policy or branch is true for any request. */
export function isAlwaysTrue(node: PolicyNode): boolean {
	if (node.engine === "allow") return true;
	if (node.engine === "sql") return isSelectTrue(node.sql?.query);
	if (node.engine !== "complex") return false;
	if (node.and?.length) return !node.or?.length && node.and.every(isAlwaysTrue);
	return (node.or ?? []).some(isAlwaysTrue);
}

/** Where an always true policy says so: the engine, `and`, or a branch of `or`. */
export function alwaysTruePath(policy: PolicyNode): PolicyPath {
	if (policy.engine !== "complex") return ["engine"];
	if (policy.and?.length) return ["and"];
	return ["or", (policy.or ?? []).findIndex(isAlwaysTrue)];
}
