import { alwaysTruePath, isAlwaysTrue, linkReferences } from "./audience.ts";
import { probeCallers } from "./callers.ts";
import { allowsGraphql } from "./matcho.ts";
import {
	applicableProbes,
	callerProbes,
	GRAPHQL_PROBE_ID,
	PROBES,
	type Probe,
	SURFACES,
	specificIdentities,
} from "./probes.ts";
import { finding, namesAccounts, type RuleInput } from "./rule-input.ts";
import type { MatchoNode } from "./tree.ts";
import type { Finding, PolicyPath, Severity } from "./types.ts";

type Passed = { identity: string; probeId: string }[];

/** Operations that expose data or administration when open to everyone. */
const SENSITIVE_OPS = [
	"Search",
	"Read",
	"Create",
	"Update",
	"Patch",
	"Delete",
	"History",
	"Transaction",
	"rpc",
	"sql",
	"sql-fhir",
	"psql",
	"notebook-psql",
	"graphql",
	"matcho",
	"settings-batch-update",
	"settings-reset",
];

export function isSensitiveOperation(id: string): boolean {
	return (
		id.startsWith("Fhir") ||
		SENSITIVE_OPS.includes(id) ||
		/import|load|export|dump/.test(id)
	);
}

function passed(
	input: RuleInput,
	identities: string[],
	probes: Probe[],
): Passed {
	return identities.flatMap((identity) =>
		probes
			.filter((probe) => input.probes?.[identity]?.[probe.id] === true)
			.map((probe) => ({ identity, probeId: probe.id })),
	);
}

function anonymousPassesAll(input: RuleInput, probes: Probe[]): boolean {
	return (
		probes.length > 0 &&
		passed(input, ["anon"], probes).length === probes.length
	);
}

/** Probe part of a finding that also has a static reason. */
function confirmation(input: RuleInput, probes: Probe[]): Finding["probe"] {
	if (!input.probes || probes.length === 0) return undefined;
	return {
		confirmed: anonymousPassesAll(input, probes),
		passed: passed(input, ["anon"], probes),
	};
}

function worstSurface(hits: Passed): string {
	const surfaces = hits.map(
		(hit) => PROBES.find((probe) => probe.id === hit.probeId)?.surface,
	);
	return SURFACES.find((surface) => surfaces.includes(surface)) ?? "data-read";
}

/** AP001: a policy without links that allows every request. */
function openPolicy(input: RuleInput, always: boolean): Finding[] {
	if (!always && !anonymousPassesAll(input, PROBES)) return [];
	const path = always ? alwaysTruePath(input.policy) : [];
	const probe = confirmation(input, PROBES);
	return [finding(input, "AP001", "critical", path, { probe })];
}

interface OpenOperation {
	id: string;
	path: PolicyPath;
	probes: Probe[];
}

/** AP002 for the open operations of one severity: one finding, at the first of them. */
function openOperationsFinding(
	input: RuleInput,
	severity: Severity,
	open: OpenOperation[],
): Finding[] {
	const [first] = open;
	if (!first) return [];
	const ids = open.map(({ id }) => id);
	return [
		finding(input, "AP002", severity, first.path, {
			details: { ids: ids.join(", ") },
			audience: ids.map((id) => ({ kind: "operation", id })),
			probe: confirmation(
				input,
				open.flatMap(({ probes }) => probes),
			),
		}),
	];
}

/** AP002: operations of the links or of the type that the policy opens to everyone. */
function openOperations(input: RuleInput, always: boolean): Finding[] {
	const links = linkReferences(input.policy);
	const open = input.scope.ops.flatMap((id) => {
		const probes = PROBES.filter((probe) => probe.op === id);
		const isOpen = always || anonymousPassesAll(input, probes);
		const index = links.indexOf(`Operation/${id}`);
		const path = index < 0 ? ["type"] : ["link", index];
		return isOpen ? [{ id, path, probes }] : [];
	});
	const sensitive = (operation: OpenOperation) =>
		isSensitiveOperation(operation.id);
	return [
		...openOperationsFinding(input, "critical", open.filter(sensitive)),
		...openOperationsFinding(
			input,
			"medium",
			open.filter((operation) => !sensitive(operation)),
		),
	];
}

/** AP001 and AP002: the policy is open to everyone and has no real condition. */
export function openToEveryone(input: RuleInput): Finding[] {
	if (!input.scope.public) return [];
	const always = isAlwaysTrue(input.policy);
	return input.scope.anyOp
		? openPolicy(input, always)
		: openOperations(input, always);
}

/**
 * Described callers whose access the probes can show. A caller whose
 * conditions name no request is left to AP018, which says the same, unless
 * linked operations limit the policy.
 */
function describedIdentities(input: RuleInput, anyCaller: boolean): string[] {
	return probeCallers(input.callers)
		.filter((caller) => !caller.unrestricted || input.scope.ops.length > 0)
		.filter((caller) => (caller.breadth === "any") === anyCaller)
		.map((caller) => caller.key);
}

function describeIdentity(input: RuleInput, identity: string): string {
	const described = probeCallers(input.callers).find(
		({ key }) => key === identity,
	);
	if (described) return described.label;
	if (identity.startsWith("client-id:")) return `Client/${identity.slice(10)}`;
	if (identity.startsWith("user-id:")) return `User/${identity.slice(8)}`;
	if (input.scope.role) return `users with the role ${input.scope.role}`;
	return "any signed-in user or client";
}

function describeIdentities(input: RuleInput, hits: Passed): string {
	const names = hits.map(({ identity }) => describeIdentity(input, identity));
	return [...new Set(names)].join(", ");
}

/** AP004 and AP005: anonymous or any authenticated caller passes a probe. */
function publicAccess(input: RuleInput): Finding[] {
	if (!input.scope.public) return [];
	const probes = applicableProbes(input.scope);
	const anyone = ["user", "client", ...describedIdentities(input, true)];
	for (const [ruleId, severity, identities] of [
		["AP004", "critical", ["anon"]],
		["AP005", "high", anyone],
	] as const) {
		const hits = passed(input, [...identities], probes);
		if (hits.length === 0) continue;
		const details = {
			surface: worstSurface(hits),
			subject: describeIdentities(input, hits),
		};
		const probe = { confirmed: true, passed: hits };
		return [finding(input, ruleId, severity, [], { details, probe })];
	}
	return [];
}

/** Identities of the callers that the policy names: by link, role or conditions. */
export function namedIdentities(input: RuleInput): string[] {
	return [
		...specificIdentities(input.scope),
		...describedIdentities(input, false),
	];
}

/** Probes that the callers named by the policy pass, each with the probes it can reach. */
function namedHits(input: RuleInput, wanted: (probe: Probe) => boolean) {
	return namedIdentities(input).flatMap((identity) =>
		passed(
			input,
			[identity],
			callerProbes(input.scope, identity).filter(wanted),
		),
	);
}

/** Medium when only accounts named one by one pass, High for a role or a group. */
export function severityOfHits(input: RuleInput, hits: Passed): Severity {
	const isAccount = (identity: string) =>
		/^(client|user)-id:/.test(identity) ||
		input.callers.list.some(
			({ key, breadth }) => key === identity && breadth === "one",
		);
	return hits.every(({ identity }) => isAccount(identity)) ? "medium" : "high";
}

/** AP006: a linked or described user, client or role can escalate to full access. */
function hiddenSuperuser(input: RuleInput): Finding[] {
	const hits = namedHits(input, (probe) => probe.escalation);
	if (hits.length === 0) return [];
	const details = { subject: describeIdentities(input, hits) };
	const probe = { confirmed: true, passed: hits };
	const severity = severityOfHits(input, hits);
	return [finding(input, "AP006", severity, [], { details, probe })];
}

/** Named callers that pass a probe of the surface, with the probes they pass. */
export function namedCallerHits(input: RuleInput, surface: string) {
	const hits = namedHits(input, (probe) => probe.surface === surface);
	return { hits, subject: describeIdentities(input, hits) };
}

/** AP004, AP005 and AP006. */
export function accessFindings(input: RuleInput): Finding[] {
	return [...publicAccess(input), ...hiddenSuperuser(input)];
}

function graphqlByProbe(input: RuleInput): Finding[] {
	const hits = namedHits(input, (probe) => probe.id === GRAPHQL_PROBE_ID);
	if (hits.length === 0) return [];
	const details = { subject: describeIdentities(input, hits) };
	const probe = { confirmed: true, passed: hits };
	const severity = severityOfHits(input, hits);
	return [finding(input, "AP014", severity, [], { details, probe })];
}

function graphqlByPattern(input: RuleInput, nodes: MatchoNode[]): Finding[] {
	const severity = namesAccounts(input) ? "medium" : "high";
	return nodes.filter(allowsGraphql).map((node) => {
		const details = { subject: "the audience of this policy" };
		return finding(input, "AP014", severity, node.path, { details });
	});
}

/** AP014: GraphQL is reachable while its access control is disabled. */
export function graphqlAccess(
	input: RuleInput,
	nodes: MatchoNode[],
): Finding[] {
	if (input.ctx.settings["module.graphql.access-control"] !== "disabled") {
		return [];
	}
	return input.probes ? graphqlByProbe(input) : graphqlByPattern(input, nodes);
}
