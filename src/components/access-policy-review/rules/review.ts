import {
	isAlwaysTrue,
	isNeverApplied,
	isSystemPolicy,
	policyAudience,
	policyScope,
} from "./audience.ts";
import { isDeadWay, policyCallers } from "./callers.ts";
import { chainedSearch } from "./chained-search.ts";
import { createReturnsMatch } from "./conditional-create.ts";
import { isDeadPattern, neverMatches } from "./dead.ts";
import {
	brokenNodes,
	publicRpc,
	rawQueryString,
	rawSqlParams,
	schemaWithoutRequired,
	sqlWithoutRequest,
	trustedHeaders,
} from "./engine-rules.ts";
import {
	appliesToNobody,
	deadCallers,
	deadReferences,
	mixedLink,
	neverApplied,
	unresolvedLinks,
} from "./links.ts";
import {
	methodNotRestricted,
	notOnIdentity,
	oneOfSiblings,
	pathWithoutPresent,
	requestNotRestricted,
	unanchoredIdentityRegex,
	unanchoredUri,
	unsafeSearchParams,
} from "./matcho.ts";
import { isValidRegex, uriPatterns } from "./pattern.ts";
import {
	accessFindings,
	graphqlAccess,
	openToEveryone,
} from "./probe-rules.ts";
import { PROBES } from "./probes.ts";
import type { RuleInput } from "./rule-input.ts";
import { updateWithoutRecord } from "./stored-record.ts";
import { SEVERITIES, statusOf } from "./summary.ts";
import { controlAccess } from "./targets.ts";
import {
	isBroken,
	type MatchoNode,
	matchoNodes,
	type NodeAt,
	policyNodes,
	policyWays,
	rawMatchoNodes,
	UNANALYZED_ENGINES,
	type Way,
	wayPatterns,
} from "./tree.ts";
import type {
	AccessPolicy,
	Finding,
	PolicyReview,
	ProbeResults,
	ReviewContext,
} from "./types.ts";

/** Rules that look at one matcho pattern. */
const PATTERN_RULES = [
	pathWithoutPresent,
	notOnIdentity,
	unanchoredUri,
	unanchoredIdentityRegex,
];

/**
 * One finding for a problem that repeats in a policy: the same rule with the
 * same details, found in several places or through several ways, is reported
 * at the first of them, and regexes with the same flaw are listed together.
 */
function mergeRepeats(findings: Finding[]): Finding[] {
	const merged = new Map<string, Finding>();
	for (const finding of findings) {
		const { pattern, ...rest } = finding.details ?? {};
		const key = [finding.ruleId, finding.severity, JSON.stringify(rest)].join();
		const first = merged.get(key);
		const patterns = first?.details?.pattern?.split(", ") ?? [];
		if (!first) merged.set(key, finding);
		else if (pattern && !patterns.includes(pattern)) {
			const details = {
				...first.details,
				pattern: `${first.details?.pattern}, ${pattern}`,
			};
			merged.set(key, { ...first, details });
		}
	}
	return [...merged.values()];
}

/**
 * Findings about the matcho patterns. A pattern that never matches is reported
 * as such and is left out of the other rules, which would describe access that
 * it does not give.
 */
function patternFindings(
	input: RuleInput,
	nodes: NodeAt[],
	live: MatchoNode[],
	ways: Way[],
): Finding[] {
	return [
		...matchoNodes(nodes).flatMap((node) => neverMatches(input, node)),
		...rawMatchoNodes(nodes).flatMap((node) => oneOfSiblings(input, node)),
		...live.flatMap((node) =>
			PATTERN_RULES.flatMap((rule) => rule(input, node)),
		),
		...ways.flatMap((way) => requestNotRestricted(input, way)),
		...ways.flatMap((way) => updateWithoutRecord(input, way)),
		...deadCallers(input, live),
	];
}

const SEARCH_GAPS = ["all", "some", "post"];

/** AP013 once per policy: the widest gap among the ways it opens search. */
function searchFindings(input: RuleInput, ways: Way[]): Finding[] {
	const gap = (finding: Finding) =>
		SEARCH_GAPS.indexOf(finding.details?.gap ?? "");
	return ways
		.flatMap((way) => unsafeSearchParams(input, way))
		.sort((a, b) => gap(a) - gap(b))
		.slice(0, 1);
}

/** AP030 once per policy: the way that is open to the widest circle of callers. */
function chainFindings(input: RuleInput, ways: Way[]): Finding[] {
	const rank = ({ severity }: Finding) => SEVERITIES.indexOf(severity);
	return ways
		.flatMap((way) => chainedSearch(input, way))
		.sort((a, b) => rank(a) - rank(b))
		.slice(0, 1);
}

/** Findings of one policy with the rules for firing together applied. */
function collectFindings(input: RuleInput, nodes: NodeAt[]): Finding[] {
	if (isNeverApplied(input.policy)) return neverApplied(input);
	const linkLevel = [
		...mixedLink(input),
		...deadReferences(input),
		...unresolvedLinks(input),
	];
	if (isBroken(input.policy)) {
		return [...brokenNodes(input, nodes), ...linkLevel];
	}
	const open = openToEveryone(input);
	if (open.length > 0) return [...open, ...mixedLink(input)];

	const live = matchoNodes(nodes).filter((node) => !isDeadPattern(node));
	const ways = policyWays(input.policy).filter((way) => !isDeadWay(way));
	const access = accessFindings(input);
	const beyondPolicy =
		access.length > 0
			? []
			: [
					...searchFindings(input, ways),
					...chainFindings(input, ways),
					...ways.flatMap((way) => createReturnsMatch(input, way)),
					...graphqlAccess(input, live),
					...controlAccess(input, ways),
				];
	return mergeRepeats([
		...access,
		...linkLevel,
		...patternFindings(input, nodes, live, ways),
		...ways.flatMap((way) =>
			methodNotRestricted(input, wayPatterns(way) ?? []),
		),
		...schemaWithoutRequired(input, nodes),
		...beyondPolicy,
		...publicRpc(input),
		...sqlWithoutRequest(input, ways),
		...rawQueryString(input, nodes, live),
		...trustedHeaders(input, nodes, live),
		...rawSqlParams(input, nodes),
		...brokenNodes(input, nodes),
	]);
}

/** Linked operations that are public through the policy and that no probe covers. */
function untestedOperations(policy: AccessPolicy): string[] {
	const scope = policyScope(policy);
	if (!scope.public || isAlwaysTrue(policy)) return [];
	return scope.ops.filter((id) => !PROBES.some((probe) => probe.op === id));
}

const SCHEMA_COMBINATORS = /"(anyOf|allOf|oneOf|if)":/;

function hasInvalidUriRegex(node: MatchoNode): boolean {
	return uriPatterns(node).some(
		({ pattern }) => pattern.startsWith("#") && !isValidRegex(pattern.slice(1)),
	);
}

/** What the rules could not analyze in this policy, as messages for the user. */
function uncheckedParts(policy: AccessPolicy, nodes: NodeAt[]): string[] {
	const engines = nodes.map(({ node }) => node.engine ?? "");
	const reasons: string[] = [];
	const untested = untestedOperations(policy);
	if (untested.length > 0) {
		reasons.push(
			`Open to anonymous requests on ${untested.join(", ")}. No simulated request covers this operation, so the condition was not tested.`,
		);
	}
	if (engines.includes("sql")) {
		reasons.push(
			"SQL policy: checked with simulated requests only. Conditions that depend on stored data were not analyzed.",
		);
	}
	if (
		nodes.some(({ node }) =>
			SCHEMA_COMBINATORS.test(JSON.stringify(node.schema ?? {})),
		)
	) {
		reasons.push("JSON Schema uses combinators that were not analyzed.");
	}
	if (engines.some((engine) => UNANALYZED_ENGINES.includes(engine))) {
		reasons.push("This engine is not analyzed.");
	}
	if (matchoNodes(nodes).some(hasInvalidUriRegex)) {
		reasons.push("The URI pattern could not be evaluated.");
	}
	return reasons;
}

/** Nobody gets access: the policy is not applied, cannot be evaluated or never matches. */
function isInactive(input: RuleInput): boolean {
	return (
		isNeverApplied(input.policy) ||
		isBroken(input.policy) ||
		input.callers.dead ||
		appliesToNobody(input)
	);
}

function analyze(
	policy: AccessPolicy,
	ctx: ReviewContext,
	probes?: ProbeResults,
): PolicyReview {
	const scope = policyScope(policy);
	const callers = policyCallers(policy);
	const audience = policyAudience(scope, callers);
	const input = { policy, scope, audience, ctx, callers, probes };
	const review: PolicyReview = {
		policy,
		audience,
		system: isSystemPolicy(policy),
		fullAccess: !scope.public && isAlwaysTrue(policy),
		inactive: isInactive(input),
		unchecked: [],
		findings: [],
		status: "ok",
	};
	if (review.system) return review;
	// An explicit superuser is not a finding, but a link to nobody still is.
	if (review.fullAccess) {
		const findings = [...deadReferences(input), ...unresolvedLinks(input)];
		return { ...review, findings, status: statusOf(findings) };
	}
	const nodes = policyNodes(policy);
	const findings = collectFindings(input, nodes);
	return {
		...review,
		unchecked: uncheckedParts(policy, nodes),
		findings,
		status: statusOf(findings),
	};
}

/**
 * Review one policy; `probes` are the results of simulated requests, if they ran.
 * A policy is user data of any shape: one the rules cannot read is reported as
 * not analyzed, so that it neither breaks the page nor looks clean.
 */
export function reviewPolicy(
	policy: AccessPolicy,
	ctx: ReviewContext,
	probes?: ProbeResults,
): PolicyReview {
	try {
		return analyze(policy, ctx, probes);
	} catch {
		return {
			policy,
			audience: [],
			system: false,
			fullAccess: false,
			inactive: false,
			unchecked: [
				"The policy has an unexpected structure and was not analyzed.",
			],
			findings: [],
			status: "review",
		};
	}
}
