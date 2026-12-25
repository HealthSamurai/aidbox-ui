/**
 * critical: anonymous requests get data or administration;
 * high: a group of callers, or anyone signed in, gets data or rights of others;
 * medium: the same for one named account, or a weakness that needs one more
 * condition to be used;
 * info: hygiene, a policy that gives nothing, or access that it states openly.
 */
export type Severity = "critical" | "high" | "medium" | "info";

export type Audience =
	| { kind: "everyone" }
	| { kind: "operation"; id: string }
	| { kind: "role"; name: string }
	/** A caller the conditions of the policy describe, as text, and the operations it is limited to. */
	| { kind: "caller"; text: string; on?: string[] }
	| { kind: "user" | "client"; id: string };

export type PolicyPath = (string | number)[];

/** A policy or a branch of a complex policy. */
export interface PolicyNode {
	engine?: string;
	matcho?: unknown;
	schema?: unknown;
	sql?: { query?: string };
	/** RPC engines: method name -> `true` or a matcho pattern. */
	rpc?: unknown;
	and?: PolicyNode[];
	or?: PolicyNode[];
}

export interface AccessPolicy extends PolicyNode {
	id: string;
	resourceType?: string;
	description?: string;
	link?: { reference?: string; resourceType?: string; id?: string }[];
	roleName?: string;
	/** Aidbox reads it only when the policy has no link and no role. */
	type?: string;
	_source?: string;
	meta?: { versionId?: string };
}

/** Passed probes of one policy: identity key -> probe id -> passed. */
export type ProbeResults = Record<string, Record<string, boolean>>;

export interface ReviewContext {
	/** Aidbox settings by name; a missing name means the value is unknown. */
	settings: Record<string, unknown>;
	/** Ids of existing resources; a missing list means it could not be read. */
	existing: {
		Client?: string[];
		User?: string[];
		Operation?: string[];
		roleNames?: string[];
	};
	/** `link` of each policy as Aidbox stores it; missing when it could not be read. */
	rawLinks?: Record<string, unknown> | undefined;
	/** Aidbox version as `/$version` gives it, for example `2611.2`; missing when unknown. */
	version?: string | undefined;
}

export interface Finding {
	ruleId: string;
	severity: Severity;
	policyId: string;
	path: PolicyPath;
	audience: Audience[];
	/** Values for the placeholders of the rule texts. */
	details?: Record<string, string>;
	/** Present when the finding is backed by simulated requests. */
	probe?: {
		confirmed: boolean;
		passed: { identity: string; probeId: string }[];
	};
}

export type PolicyStatus = "danger" | "review" | "ok";

export interface PolicyReview {
	policy: AccessPolicy;
	audience: Audience[];
	system: boolean;
	fullAccess: boolean;
	/** The policy gives access to nobody. */
	inactive: boolean;
	/** Reasons why a part of the policy was not analyzed. */
	unchecked: string[];
	findings: Finding[];
	status: PolicyStatus;
}
