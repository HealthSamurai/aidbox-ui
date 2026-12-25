import { ErrorResponse } from "@health-samurai/aidbox-client";
import {
	Alert,
	AlertDescription,
	AlertTitle,
	Button,
	Combobox,
	SegmentControl,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
	Tag,
	Tile,
} from "@health-samurai/react-components";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { FindingSheet } from "./finding-sheet";
import {
	AudienceList,
	audienceLabel,
	CallerAccessTags,
	PolicyLink,
	type PolicyState,
	PolicyStatusTag,
	policyRank,
	SEVERITY_LABEL,
	SeverityTag,
} from "./labels";
import { findingText } from "./rules/catalog";
import {
	countBySeverity,
	findingKey,
	openStatus,
	SEVERITIES,
} from "./rules/summary";
import type { PolicyReview } from "./rules/types";
import {
	type AccessPolicyReview,
	type ReviewedFinding,
	useAccessPolicyReview,
} from "./use-review";

type View = "findings" | "policies" | "callers";

interface Filters {
	severity: string;
	engine: string;
	audience: string;
}

const AUDIENCE_OPTIONS = [
	{ value: "", label: "Any audience" },
	{ value: "everyone", label: "Everyone" },
	{ value: "operation", label: "Operation" },
	{ value: "role", label: "Role" },
	{ value: "subject", label: "User or client" },
	{ value: "caller", label: "Named by conditions" },
];

function audienceGroup(kind: string): string {
	return kind === "user" || kind === "client" ? "subject" : kind;
}

function matchesFilters(item: ReviewedFinding, filters: Filters): boolean {
	const { finding, review } = item;
	const groups = review.audience.map((audience) =>
		audienceGroup(audience.kind),
	);
	return (
		(!filters.severity || finding.severity === filters.severity) &&
		(!filters.engine || review.policy.engine === filters.engine) &&
		(!filters.audience || groups.includes(filters.audience))
	);
}

function bySeverity(a: ReviewedFinding, b: ReviewedFinding): number {
	return (
		SEVERITIES.indexOf(a.finding.severity) -
			SEVERITIES.indexOf(b.finding.severity) ||
		a.finding.policyId.localeCompare(b.finding.policyId)
	);
}

function Summary({ review }: { review: AccessPolicyReview }) {
	const open = review.findings.filter(
		(item) => item.acknowledged === undefined,
	);
	const counts = countBySeverity(open.map((item) => item.finding));
	const global = review.reviews.filter(
		(r) =>
			!r.inactive &&
			r.audience.some((audience) => audience.kind === "everyone"),
	);
	return (
		<div className="flex items-center gap-2 px-4 py-3 border-b border-border-secondary">
			<Tile label="Policies" value={review.reviews.length} />
			<Tile label="Global" value={global.length} />
			{SEVERITIES.map((severity) => (
				<Tile
					key={severity}
					label={SEVERITY_LABEL[severity]}
					value={counts[severity]}
				/>
			))}
			<div className="flex-1" />
			<span className="typo-body-xs text-text-tertiary">
				{review.isChecking
					? "Checking…"
					: `Checked at ${new Date(review.checkedAt).toLocaleTimeString()}`}
			</span>
			<Button
				variant="secondary"
				disabled={review.isChecking}
				onClick={review.refresh}
			>
				<RefreshCw />
				Refresh
			</Button>
		</div>
	);
}

function Notices({ review }: { review: AccessPolicyReview }) {
	const loaded = review.reviews.length;
	return (
		<div className="flex flex-col gap-2 px-4 empty:hidden pt-3">
			{review.total > loaded && (
				<Alert variant="warning">
					<AlertDescription>
						Only the first {loaded} of {review.total} policies were checked.
					</AlertDescription>
				</Alert>
			)}
			{review.probesFailed && (
				<Alert variant="warning">
					<AlertDescription>
						Dynamic checks did not run. Findings are based on the policy text
						only.
					</AlertDescription>
				</Alert>
			)}
		</div>
	);
}

function CleanState() {
	return (
		<div className="p-4">
			<Alert variant="success">
				<AlertTitle>No issues found</AlertTitle>
				<AlertDescription>
					This is a check against known patterns, not a guarantee. SMART scopes,
					compartments, security labels and client configuration are not
					covered.
				</AlertDescription>
			</Alert>
		</div>
	);
}

function IntendedTag() {
	return (
		<Tag size="small" color="gray" vibrance="subtle">
			Intended
		</Tag>
	);
}

function FindingsTable({
	items,
	settings,
	onSelect,
}: {
	items: ReviewedFinding[];
	settings: AccessPolicyReview["settings"];
	onSelect: (item: ReviewedFinding) => void;
}) {
	return (
		<Table stickyHeader>
			<TableHeader>
				<TableRow>
					<TableHead>Severity</TableHead>
					<TableHead>Policy</TableHead>
					<TableHead>Finding</TableHead>
					<TableHead>Applies to</TableHead>
					<TableHead />
				</TableRow>
			</TableHeader>
			<TableBody>
				{items.map((item) => {
					const text = findingText(item.finding, settings);
					return (
						<TableRow
							key={findingKey(item.finding)}
							className="cursor-pointer"
							onClick={() => onSelect(item)}
						>
							<TableCell>
								<SeverityTag severity={item.finding.severity} />
							</TableCell>
							<TableCell>
								<PolicyLink id={item.finding.policyId} />
							</TableCell>
							<TableCell className="whitespace-normal">
								<div className="typo-label">{text.title}</div>
								<div className="text-text-secondary">{text.summary}</div>
							</TableCell>
							<TableCell className="whitespace-normal">
								<AudienceList audience={item.finding.audience} />
							</TableCell>
							<TableCell>
								{item.acknowledged !== undefined && <IntendedTag />}
								{item.finding.probe?.confirmed && (
									<Tag size="small" color="red" vibrance="subtle">
										Confirmed by probe
									</Tag>
								)}
							</TableCell>
						</TableRow>
					);
				})}
			</TableBody>
		</Table>
	);
}

interface PolicyRow extends PolicyState {
	items: ReviewedFinding[];
}

/** Every policy with its findings; the status counts only the open ones. */
function policyRows(review: AccessPolicyReview): PolicyRow[] {
	const rows = review.reviews.map((policyReview) => {
		const items = review.findings
			.filter((item) => item.review === policyReview)
			.sort(bySeverity);
		const open = items.filter((item) => item.acknowledged === undefined);
		const status = openStatus(
			policyReview,
			open.map((item) => item.finding),
		);
		return { review: policyReview, items, status };
	});
	return rows.sort(
		(a, b) =>
			policyRank(a) - policyRank(b) ||
			a.review.policy.id.localeCompare(b.review.policy.id),
	);
}

/** Findings of one policy; each opens its card, where a mark can be undone. */
function PolicyFindings({
	items,
	settings,
	onSelect,
}: {
	items: ReviewedFinding[];
	settings: AccessPolicyReview["settings"];
	onSelect: (item: ReviewedFinding) => void;
}) {
	return (
		<div className="flex flex-col items-start gap-1">
			{items.map((item) => (
				<div key={findingKey(item.finding)} className="flex items-center gap-2">
					<SeverityTag severity={item.finding.severity} />
					<Button variant="link" size="small" onClick={() => onSelect(item)}>
						{findingText(item.finding, settings).title}
					</Button>
					{item.acknowledged !== undefined && <IntendedTag />}
				</div>
			))}
		</div>
	);
}

function PoliciesTable({
	review,
	onSelect,
}: {
	review: AccessPolicyReview;
	onSelect: (item: ReviewedFinding) => void;
}) {
	return (
		<Table stickyHeader>
			<TableHeader>
				<TableRow>
					<TableHead>Policy</TableHead>
					<TableHead>Engine</TableHead>
					<TableHead>Applies to</TableHead>
					<TableHead>Status</TableHead>
					<TableHead>Findings</TableHead>
					<TableHead>Not checked</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{policyRows(review).map((row) => (
					<TableRow key={row.review.policy.id}>
						<TableCell>
							<PolicyLink id={row.review.policy.id} />
						</TableCell>
						<TableCell>{row.review.policy.engine ?? "—"}</TableCell>
						<TableCell className="whitespace-normal">
							<AudienceList audience={row.review.audience} />
						</TableCell>
						<TableCell>
							<PolicyStatusTag review={row.review} status={row.status} />
						</TableCell>
						<TableCell>
							<PolicyFindings
								items={row.items}
								settings={review.settings}
								onSelect={onSelect}
							/>
						</TableCell>
						<TableCell className="whitespace-normal text-text-secondary">
							{row.review.unchecked.join(" ")}
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

/**
 * What each caller can do through all of its policies together: policies are
 * combined with OR, so the sum is what matters.
 */
function CallersTable({ review }: { review: AccessPolicyReview }) {
	return (
		<>
			<div className="px-4 py-2 typo-body-xs text-text-tertiary">
				Access that simulated requests found for each caller, through all of its
				policies together. Conditions on resource ids and on stored data are not
				covered.
			</div>
			<Table stickyHeader>
				<TableHeader>
					<TableRow>
						<TableHead>Caller</TableHead>
						<TableHead>Access</TableHead>
						<TableHead>Policies</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{review.byCaller.map((access) => (
						<TableRow key={JSON.stringify(access.audience)}>
							<TableCell className="whitespace-normal">
								{audienceLabel(access.audience)}
							</TableCell>
							<TableCell>
								<CallerAccessTags access={access} />
							</TableCell>
							<TableCell className="whitespace-normal">
								<div className="flex flex-wrap gap-x-3 gap-y-1">
									{access.policies.map((id) => (
										<PolicyLink key={id} id={id} />
									))}
								</div>
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</>
	);
}

function FilterBar({
	reviews,
	filters,
	onChange,
}: {
	reviews: PolicyReview[];
	filters: Filters;
	onChange: (filters: Filters) => void;
}) {
	const engines = [...new Set(reviews.map((r) => r.policy.engine ?? ""))];
	const severityOptions = [
		{ value: "", label: "Any severity" },
		...SEVERITIES.map((value) => ({ value, label: SEVERITY_LABEL[value] })),
	];
	const engineOptions = [
		{ value: "", label: "Any engine" },
		...engines.filter(Boolean).map((value) => ({ value, label: value })),
	];
	return (
		<>
			<Combobox
				options={severityOptions}
				value={filters.severity}
				onValueChange={(severity) => onChange({ ...filters, severity })}
				placeholder="Any severity"
				className="w-44"
			/>
			<Combobox
				options={engineOptions}
				value={filters.engine}
				onValueChange={(engine) => onChange({ ...filters, engine })}
				placeholder="Any engine"
				className="w-44"
			/>
			<Combobox
				options={AUDIENCE_OPTIONS}
				value={filters.audience}
				onValueChange={(audience) => onChange({ ...filters, audience })}
				placeholder="Any audience"
				className="w-44"
			/>
		</>
	);
}

function LoadError({ error }: { error: Error }) {
	const forbidden =
		error instanceof ErrorResponse &&
		error.responseWithMeta.response.status === 403;
	return (
		<div className="p-4">
			<Alert variant={forbidden ? "warning" : "critical"}>
				<AlertDescription>
					{forbidden
						? "You do not have access to AccessPolicy resources, so they cannot be reviewed."
						: `Access policies could not be loaded: ${error.message}`}
				</AlertDescription>
			</Alert>
		</div>
	);
}

function FindingsView({
	review,
	filters,
	showIntended,
	onSelect,
}: {
	review: AccessPolicyReview;
	filters: Filters;
	showIntended: boolean;
	onSelect: (item: ReviewedFinding) => void;
}) {
	const open = review.findings.filter(
		(item) => item.acknowledged === undefined,
	);
	if (open.length === 0 && !showIntended) {
		if (!review.isChecking) return <CleanState />;
		return <div className="p-4 text-text-secondary">Checking policies…</div>;
	}
	const items = (showIntended ? review.findings : open)
		.filter((item) => matchesFilters(item, filters))
		.sort(bySeverity);
	if (items.length === 0) {
		return (
			<div className="p-4 text-text-secondary">
				No findings match the filters.
			</div>
		);
	}
	return (
		<FindingsTable
			items={items}
			settings={review.settings}
			onSelect={onSelect}
		/>
	);
}

export function AccessPoliciesTab() {
	const review = useAccessPolicyReview({ active: true });
	const navigate = useNavigate();
	const search = useSearch({ from: "/database/" });
	const [view, setView] = useState<View>("findings");
	const [showIntended, setShowIntended] = useState(false);
	const [filters, setFilters] = useState<Filters>({
		severity: "",
		engine: "",
		audience: "",
	});

	const selectFinding = (finding: string | undefined) =>
		navigate({ to: "/database", search: { tab: "access-policies", finding } });
	const selected = review.findings.find(
		(item) => findingKey(item.finding) === search.finding,
	);
	const intended = review.findings.filter(
		(item) => item.acknowledged !== undefined,
	).length;

	if (review.error) return <LoadError error={review.error} />;
	if (review.isLoading) {
		return <div className="p-4 text-text-secondary">Loading policies…</div>;
	}
	return (
		<div className="flex flex-col h-full">
			<Summary review={review} />
			<Notices review={review} />
			<div className="flex items-center gap-2 px-4 py-3 border-b border-border-secondary">
				<SegmentControl
					value={view}
					onValueChange={setView}
					items={[
						{ value: "findings", label: "Findings" },
						{ value: "policies", label: "All policies" },
						{ value: "callers", label: "By caller" },
					]}
				/>
				{view === "findings" && (
					<FilterBar
						reviews={review.reviews}
						filters={filters}
						onChange={setFilters}
					/>
				)}
				{view === "findings" && intended > 0 && (
					<Button variant="link" onClick={() => setShowIntended(!showIntended)}>
						{showIntended ? "Hide" : "Show"} intended ({intended})
					</Button>
				)}
			</div>
			<div className="flex-1 overflow-auto">
				{view === "findings" && (
					<FindingsView
						review={review}
						filters={filters}
						showIntended={showIntended}
						onSelect={(item) => selectFinding(findingKey(item.finding))}
					/>
				)}
				{view === "policies" && (
					<PoliciesTable
						review={review}
						onSelect={(item) => selectFinding(findingKey(item.finding))}
					/>
				)}
				{view === "callers" && <CallersTable review={review} />}
			</div>
			<FindingSheet
				item={selected}
				settings={review.settings}
				onClose={() => selectFinding(undefined)}
				onRecheck={review.refresh}
				onAcknowledge={review.setAcknowledged}
			/>
		</div>
	);
}
