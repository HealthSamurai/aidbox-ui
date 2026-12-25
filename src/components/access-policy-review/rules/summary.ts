import type { Finding, PolicyReview, PolicyStatus, Severity } from "./types.ts";

export const SEVERITIES: Severity[] = ["critical", "high", "medium", "info"];

export interface ReviewBadge {
	tone: "danger" | "warning";
	count: number;
}

export function countBySeverity(findings: Finding[]): Record<Severity, number> {
	const counts = { critical: 0, high: 0, medium: 0, info: 0 };
	for (const finding of findings) counts[finding.severity] += 1;
	return counts;
}

/** Red with the number of Critical and High findings, yellow when only Medium are left. */
export function reviewBadge(findings: Finding[]): ReviewBadge | undefined {
	const counts = countBySeverity(findings);
	const danger = counts.critical + counts.high;
	if (danger > 0) return { tone: "danger", count: danger };
	if (counts.medium > 0) return { tone: "warning", count: counts.medium };
	return undefined;
}

export function statusOf(findings: Finding[]): PolicyStatus {
	const counts = countBySeverity(findings);
	if (counts.critical + counts.high > 0) return "danger";
	return counts.medium > 0 ? "review" : "ok";
}

/**
 * Status of a policy by the findings that are still open; "intended" when the
 * findings that set its status are all marked as intended.
 */
export function openStatus(
	review: PolicyReview,
	open: Finding[],
): PolicyStatus | "intended" {
	if (review.findings.length === 0) return review.status;
	const status = statusOf(open);
	return status === "ok" && review.status !== "ok" ? "intended" : status;
}

/** Stable id of a finding for lists and for the address bar. */
export function findingKey(finding: Finding): string {
	return [finding.policyId, finding.ruleId, ...finding.path].join("~");
}

/** "Reviewed, intended" marks are kept per policy version, so any edit resets them. */
export function acknowledgementKey(
	finding: Finding,
	versionId: string | undefined,
): string {
	return [findingKey(finding), versionId ?? ""].join("~");
}
