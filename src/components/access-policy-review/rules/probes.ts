import {
	isAlwaysTrue,
	isNeverApplied,
	isSystemPolicy,
	type PolicyScope,
	policyScope,
	subjectIdentity,
} from "./audience.ts";
import { callerKeyRequest, describedCallers, probeCallers } from "./callers.ts";
import { isBroken } from "./tree.ts";
import type { AccessPolicy, ProbeResults } from "./types.ts";

/** What a passed probe gives access to, most dangerous first. */
export const SURFACES = [
	"admin",
	"security-write",
	"data-write",
	"security-read",
	"data-read",
] as const;

export type Surface = (typeof SURFACES)[number];

export interface Probe {
	id: string;
	surface: Surface;
	/** Passing it lets the caller grant themselves any permission. */
	escalation: boolean;
	/** Id of the Aidbox operation that serves the request. */
	op: string;
	request: { "request-method": string; uri: string; resource?: unknown };
}

function probe(
	id: string,
	surface: Surface,
	escalation: boolean,
	op: string,
	method: string,
	uri: string,
	resource?: unknown,
): Probe {
	const request = { "request-method": method, uri };
	return {
		id,
		surface,
		escalation,
		op,
		request: resource === undefined ? request : { ...request, resource },
	};
}

const probeResource = (resourceType: string, extra: object = {}) => ({
	resourceType,
	id: "ap-probe",
	...extra,
});

/** Simulated requests for /auth/test-policy; operation ids are verified on Aidbox. */
export const PROBES: Probe[] = [
	probe(
		"data-search",
		"data-read",
		false,
		"FhirSearch",
		"get",
		"/fhir/Patient",
	),
	probe(
		"data-read",
		"data-read",
		false,
		"FhirRead",
		"get",
		"/fhir/Patient/ap-probe",
	),
	probe(
		"data-search-observation",
		"data-read",
		false,
		"FhirSearch",
		"get",
		"/fhir/Observation",
	),
	probe("data-search-aidbox", "data-read", false, "Search", "get", "/Patient"),
	probe(
		"data-create",
		"data-write",
		false,
		"FhirCreate",
		"post",
		"/fhir/Patient",
		{
			resourceType: "Patient",
		},
	),
	probe(
		"data-update",
		"data-write",
		false,
		"FhirUpdate",
		"put",
		"/fhir/Patient/ap-probe",
		probeResource("Patient"),
	),
	probe(
		"data-delete",
		"data-write",
		false,
		"FhirDelete",
		"delete",
		"/fhir/Patient/ap-probe",
	),
	probe(
		"data-patch",
		"data-write",
		false,
		"FhirPatch",
		"patch",
		"/fhir/Patient/ap-probe",
		probeResource("Patient"),
	),
	probe(
		"data-history",
		"data-read",
		false,
		"FhirHistory",
		"get",
		"/fhir/Patient/ap-probe/_history",
	),
	probe(
		"security-read-policy",
		"security-read",
		false,
		"FhirSearch",
		"get",
		"/fhir/AccessPolicy",
	),
	probe(
		"security-read-client",
		"security-read",
		false,
		"FhirSearch",
		"get",
		"/fhir/Client",
	),
	probe(
		"security-read-secret",
		"security-read",
		false,
		"FhirSearch",
		"get",
		"/fhir/IdentityProvider",
	),
	probe(
		"security-write-policy",
		"security-write",
		true,
		"FhirUpdate",
		"put",
		"/fhir/AccessPolicy/ap-probe",
		probeResource("AccessPolicy", { engine: "allow" }),
	),
	probe(
		"security-write-client",
		"security-write",
		true,
		"FhirUpdate",
		"put",
		"/fhir/Client/ap-probe",
		probeResource("Client"),
	),
	probe(
		"security-write-user",
		"security-write",
		true,
		"FhirUpdate",
		"put",
		"/fhir/User/ap-probe",
		probeResource("User"),
	),
	probe(
		"security-write-role",
		"security-write",
		true,
		"FhirUpdate",
		"put",
		"/fhir/Role/ap-probe",
		probeResource("Role"),
	),
	probe(
		"security-write-introspector",
		"security-write",
		true,
		"FhirUpdate",
		"put",
		"/fhir/TokenIntrospector/ap-probe",
		probeResource("TokenIntrospector"),
	),
	probe(
		"security-write-policy-aidbox",
		"security-write",
		true,
		"Update",
		"put",
		"/AccessPolicy/ap-probe",
		probeResource("AccessPolicy", { engine: "allow" }),
	),
	probe("admin-sql", "admin", true, "sql", "post", "/$sql"),
	probe("admin-psql", "admin", true, "psql", "post", "/$psql"),
	probe("admin-rpc", "admin", true, "rpc", "post", "/rpc"),
	probe(
		"admin-import",
		"admin",
		true,
		"fhir-bulk-import",
		"post",
		"/fhir/$import",
	),
	probe("admin-load", "admin", true, "bulk-load-all", "post", "/$load"),
	probe(
		"admin-export",
		"admin",
		false,
		"start-fhir-system-level-export",
		"get",
		"/fhir/$export",
	),
	probe("admin-graphql", "admin", false, "graphql", "post", "/$graphql", {
		query: "{ __typename }",
	}),
];

export const GRAPHQL_PROBE_ID = "admin-graphql";

/** Reads a resource type that returns its secrets as plain text. */
export const SECRET_PROBE_ID = "security-read-secret";

/** Request fields that describe who sends the simulated request. */
export function identityRequest(identity: string): Record<string, unknown> {
	const described = callerKeyRequest(identity);
	if (described) return described;
	if (identity === "user") {
		return { user: { id: "ap-probe-user", resourceType: "User" } };
	}
	if (identity === "client") {
		return { client: { id: "ap-probe-client", resourceType: "Client" } };
	}
	const separator = identity.indexOf(":");
	if (separator < 0) return {};
	return { [identity.slice(0, separator)]: identity.slice(separator + 1) };
}

/** Identities of the linked users and clients, and a plain user for a role. */
export function specificIdentities(scope: PolicyScope): string[] {
	const linked = scope.subjects.map(subjectIdentity);
	return scope.role ? [...linked, "user"] : linked;
}

/** Probes the policy can apply to: all of them, or those of the linked operations. */
export function applicableProbes(scope: PolicyScope): Probe[] {
	if (scope.ops.length === 0) return PROBES;
	return PROBES.filter((p) => scope.ops.includes(p.op));
}

/** Probes for one caller: only a linked user or client is not limited to the linked operations. */
export function callerProbes(scope: PolicyScope, identity: string): Probe[] {
	const linked = scope.subjects.map(subjectIdentity).includes(identity);
	return linked && !scope.role ? PROBES : applicableProbes(scope);
}

export interface ProbeStep {
	identity: string;
	probes: Probe[];
}

export interface ProbePlan {
	first: ProbeStep[];
	/** Runs only when the anonymous identity passes nothing. */
	fallback: ProbeStep[];
}

/** Simulated requests worth running for a policy; none if it is a system one, gives full access or never applies. */
export function probePlan(policy: AccessPolicy): ProbePlan {
	const scope = policyScope(policy);
	const always = isAlwaysTrue(policy);
	const skip =
		isSystemPolicy(policy) || isBroken(policy) || isNeverApplied(policy);
	if (skip || (always && !scope.public)) return { first: [], fallback: [] };

	const applicable = applicableProbes(scope);
	const callers = probeCallers(describedCallers(policy)).map(
		(caller) => caller.key,
	);
	const specific = [...specificIdentities(scope), ...callers].map(
		(identity) => ({ identity, probes: callerProbes(scope, identity) }),
	);
	if (!scope.public) return { first: specific, fallback: [] };
	const generic = ["user", "client"].map((identity) => ({
		identity,
		probes: applicable,
	}));
	return {
		first: [
			{ identity: "anon", probes: applicable },
			...(always ? [] : specific),
		],
		fallback: always ? [] : generic,
	};
}

export function needsFallback(plan: ProbePlan, results: ProbeResults): boolean {
	const anonymousPassed = Object.values(results.anon ?? {}).some(Boolean);
	return plan.fallback.length > 0 && !anonymousPassed;
}
