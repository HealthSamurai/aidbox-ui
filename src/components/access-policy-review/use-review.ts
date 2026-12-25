import { useQueryClient } from "@tanstack/react-query";
import { useLocalStorage } from "../../hooks";
import {
	refreshAccessPolicyReview,
	usePolicyData,
	usePolicyProbes,
} from "./api";
import { accessByCaller } from "./rules/by-caller";
import { reviewPolicy } from "./rules/review";
import { acknowledgementKey, reviewBadge } from "./rules/summary";
import type { Finding, PolicyReview } from "./rules/types";

/** Reasons of the "Reviewed, intended" marks by acknowledgement key; kept in this browser only. */
type Acknowledgements = Record<string, string>;

export interface ReviewedFinding {
	finding: Finding;
	review: PolicyReview;
	/** Reason given when the finding was marked as intended. */
	acknowledged: string | undefined;
}

/**
 * The review of all policies. The sidebar calls it with `active: false`: it reads
 * the shared cache and never starts simulated requests. The tab passes `true`.
 */
export function useAccessPolicyReview({ active }: { active: boolean }) {
	const data = usePolicyData({ refetchOnMount: active });
	const probes = usePolicyProbes(data.data?.policies, active);
	const queryClient = useQueryClient();
	const [acknowledgements, setAcknowledgements] =
		useLocalStorage<Acknowledgements>({
			key: "access-policy-review-acknowledged",
			defaultValue: {},
			getInitialValueInEffect: false,
		});

	const loaded = data.data;
	const policies = loaded?.policies ?? [];
	/** Results of simulated requests that were taken for the current version of a policy. */
	const results = Object.fromEntries(
		policies.map((policy) => {
			const run = probes.data?.[policy.id];
			const fresh = run && run.versionId === policy.meta?.versionId;
			return [policy.id, fresh ? run.results : undefined];
		}),
	);
	const reviews = policies.map((policy) =>
		reviewPolicy(
			policy,
			loaded?.ctx ?? { settings: {}, existing: {} },
			results[policy.id],
		),
	);
	const findings: ReviewedFinding[] = reviews.flatMap((review) =>
		review.findings.map((finding) => ({
			finding,
			review,
			acknowledged:
				acknowledgements[
					acknowledgementKey(finding, review.policy.meta?.versionId)
				],
		})),
	);
	const open = findings.filter((item) => item.acknowledged === undefined);

	const setAcknowledged = (
		item: ReviewedFinding,
		reason: string | undefined,
	) => {
		const key = acknowledgementKey(
			item.finding,
			item.review.policy.meta?.versionId,
		);
		setAcknowledgements((current) => {
			const { [key]: _removed, ...rest } = current;
			return reason === undefined ? rest : { ...rest, [key]: reason };
		});
	};

	return {
		reviews,
		findings,
		byCaller: accessByCaller(reviews, results),
		badge: reviewBadge(open.map((item) => item.finding)),
		total: loaded?.total ?? 0,
		settings: loaded?.ctx.settings ?? {},
		checkedAt: probes.dataUpdatedAt || data.dataUpdatedAt,
		isLoading: data.isLoading,
		isChecking: data.isFetching || probes.isFetching,
		error: data.error,
		probesFailed:
			probes.isError ||
			Object.values(probes.data ?? {}).some((run) => !run.results),
		refresh: () => refreshAccessPolicyReview(queryClient),
		setAcknowledged,
	};
}

export type AccessPolicyReview = ReturnType<typeof useAccessPolicyReview>;
