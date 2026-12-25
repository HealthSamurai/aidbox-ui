import { audienceIdentities, policyScope } from "./audience.ts";
import { policyCallers } from "./callers.ts";
import { PROBES, SURFACES, type Surface } from "./probes.ts";
import type { Audience, PolicyReview, ProbeResults } from "./types.ts";

/** What one caller can do through all the policies that apply to it. */
export interface CallerAccess {
	audience: Audience;
	policies: string[];
	/** Surfaces that the simulated requests of the caller reach, most dangerous first. */
	surfaces: Surface[];
	/** One of the policies allows everything. */
	fullAccess: boolean;
	/** Some of the policies have no results of simulated requests. */
	unchecked: boolean;
}

function passedSurfaces(results: Record<string, boolean> | undefined) {
	return SURFACES.filter((surface) =>
		PROBES.some(
			(probe) => probe.surface === surface && results?.[probe.id] === true,
		),
	);
}

/** The caller without the operations that one policy limits it to. */
function wholeCaller(audience: Audience): Audience {
	return audience.kind === "caller"
		? { kind: "caller", text: audience.text }
		: audience;
}

function rank(access: CallerAccess): number {
	if (access.fullAccess) return -1;
	const [worst] = access.surfaces;
	return worst ? SURFACES.indexOf(worst) : SURFACES.length;
}

/**
 * The policies grouped by caller, with the union of what the caller reaches.
 * Policies are combined with OR, so a caller has the sum of its policies.
 */
export function accessByCaller(
	reviews: PolicyReview[],
	probes: Record<string, ProbeResults | undefined>,
): CallerAccess[] {
	const byCaller = new Map<string, CallerAccess>();
	for (const review of reviews) {
		const skip = review.system || review.inactive;
		if (skip || review.audience.length === 0) continue;
		const { policy } = review;
		const results = probes[policy.id];
		const reach = audienceIdentities(
			policyScope(policy),
			policyCallers(policy),
		);
		for (const { audience, identity } of reach) {
			const caller = wholeCaller(audience);
			const key = JSON.stringify(caller);
			const row = byCaller.get(key);
			const passed = passedSurfaces(results?.[identity]);
			byCaller.set(key, {
				audience: caller,
				policies: [...(row?.policies ?? []), policy.id],
				surfaces: SURFACES.filter(
					(surface) =>
						row?.surfaces.includes(surface) || passed.includes(surface),
				),
				fullAccess: row?.fullAccess === true || review.fullAccess,
				unchecked: row?.unchecked === true || (!review.fullAccess && !results),
			});
		}
	}
	return [...byCaller.values()].sort((a, b) => rank(a) - rank(b));
}
