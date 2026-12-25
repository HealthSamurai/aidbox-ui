import { Tag } from "@health-samurai/react-components";
import { useNavigate } from "@tanstack/react-router";
import {
	type IndexCandidate,
	type ParamRef,
	paramRefKey,
} from "../../../api/performance";
import { DataTable } from "../../data-table";
import type { ColumnDef } from "../../data-table/types";
import type { SearchParamShape } from "../../SearchParameter/types";
import { formatCalls, formatDuration } from "../format";
import { type BuildRecord, type SinceBuild, sinceBuild } from "./build-store";
import {
	formatShape,
	paramCoverage,
	parseShapeKey,
	type ShapeCoverage,
	shapeCandidates,
	shapeCoverage,
} from "./shape";

/** A shape counts as slow from this mean time. */
export const SLOW_MEAN_MS = 100;

export type ShapeRow = {
	resourceType: string;
	params: string[];
	label: string;
	calls: number;
	meanMs: number;
	/** Part of the total time of all searches, 0..1. */
	share: number;
	coverage: ShapeCoverage | "loading";
	/** Calls made after an index for this shape was built from this browser. */
	sinceBuild: SinceBuild | null;
};

/** Search parameters of a shape that can be matched to index candidates. */
export function shapeParamRefs(shape: SearchParamShape): ParamRef[] {
	return shape.search_params.flatMap((key) => {
		const { code } = parseShapeKey(key);
		return code ? [{ resourceType: shape.resource_type, code }] : [];
	});
}

export function toShapeRow(
	shape: SearchParamShape,
	totalTimeMs: number,
	candidates: Map<string, IndexCandidate[]>,
	builds: Record<string, BuildRecord>,
): ShapeRow {
	const candidatesOf = (code: string) =>
		candidates.get(paramRefKey({ resourceType: shape.resource_type, code }));
	const coverage = shapeCoverage(
		shape.search_params.map((key) => {
			const param = parseShapeKey(key);
			return paramCoverage(param, candidatesOf(param.code ?? ""));
		}),
	);
	const existing = shapeCandidates(shape.search_params, candidatesOf)
		.filter((c) => c.exists)
		.map((c) => c.name);
	return {
		resourceType: shape.resource_type,
		params: shape.search_params,
		label: formatShape(shape.resource_type, shape.search_params),
		calls: shape.calls,
		meanMs: shape.mean_time_ms,
		share: totalTimeMs > 0 ? shape.total_time_ms / totalTimeMs : 0,
		coverage,
		sinceBuild: sinceBuild(shape, existing, builds),
	};
}

export const isSlowAndUncovered = (row: ShapeRow) =>
	row.meanMs >= SLOW_MEAN_MS &&
	(row.coverage === "missing" || row.coverage === "partly");

const COVERAGE: Record<
	ShapeCoverage,
	{ label: string; color: "green" | "yellow" | "red" | "gray"; hint: string }
> = {
	covered: {
		label: "Covered",
		color: "green",
		hint: "Every parameter of this shape has a matching index",
	},
	partly: {
		label: "Partly",
		color: "yellow",
		hint: "Only some parameters of this shape have a matching index",
	},
	missing: {
		label: "Missing",
		color: "red",
		hint: "No parameter of this shape has a matching index",
	},
	unknown: {
		label: "Not analyzed",
		color: "gray",
		hint: "Chains, _has and keys that are not search parameters cannot be matched to an index",
	},
};

function CoverageTag({ coverage }: { coverage: ShapeRow["coverage"] }) {
	if (coverage === "loading")
		return <span className="text-text-tertiary">…</span>;
	const { label, color, hint } = COVERAGE[coverage];
	return (
		<Tag
			size="small"
			shape="round"
			vibrance="subtle"
			color={color}
			title={hint}
		>
			{label}
		</Tag>
	);
}

function ShareBar({ share }: { share: number }) {
	const percent = share * 100;
	return (
		<div className="flex items-center gap-2">
			<div className="h-1.5 w-24 rounded bg-bg-tertiary overflow-hidden">
				<div
					className="h-full rounded bg-bg-link"
					style={{ width: `${percent}%` }}
				/>
			</div>
			<span className="tabular-nums">{percent.toFixed(1)}%</span>
		</div>
	);
}

/**
 * Statistics are cumulative, so the mean over all calls barely moves after an index is built.
 * For a shape whose index was built here the mean of the calls since then is shown next to the old one.
 */
export function MeanTime({
	meanMs,
	since,
}: {
	meanMs: number;
	since: SinceBuild | null;
}) {
	// No "before" to compare with: every recorded call was made with the index.
	if (since?.beforeMeanMs === undefined) return formatDuration(meanMs);
	return (
		<span
			title={`${formatCalls(since.calls)} since index ${since.index} was built`}
		>
			<span className="text-text-tertiary line-through mr-2">
				{formatDuration(since.beforeMeanMs)}
			</span>
			<span className="text-text-success-primary">
				{formatDuration(since.meanMs)}
			</span>
		</span>
	);
}

const COLUMNS: ColumnDef<ShapeRow>[] = [
	{
		id: "shape",
		header: "Search shape",
		minSize: 240,
		grow: true,
		cell: (r) => <span className="font-mono">{r.label}</span>,
	},
	{
		id: "calls",
		header: "Calls",
		headerTooltip: "Successful searches recorded for this shape",
		defaultSize: 110,
		className: "text-right tabular-nums",
		cell: (r) => r.calls.toLocaleString(),
	},
	{
		id: "mean",
		header: "Mean time",
		headerTooltip:
			"Time of the search query on the server, mean over all recorded calls. Counting the total, building the response and the network are not included. After an index is built from this page: the old mean, then the mean of calls made since the build",
		defaultSize: 190,
		className: "text-right tabular-nums",
		cell: (r) => <MeanTime meanMs={r.meanMs} since={r.sinceBuild} />,
	},
	{
		id: "share",
		header: "Share of time",
		headerTooltip: "Part of the total time of all recorded searches",
		defaultSize: 200,
		cell: (r) => <ShareBar share={r.share} />,
	},
	{
		id: "coverage",
		header: "Index coverage",
		defaultSize: 150,
		cell: (r) => <CoverageTag coverage={r.coverage} />,
	},
];

export function SlowSearches({ rows }: { rows: ShapeRow[] }) {
	const navigate = useNavigate();
	return (
		<DataTable
			data={rows}
			columns={COLUMNS}
			rowKey={(r) => r.label}
			resizable
			tableId="database-performance-slow-searches"
			onRowClick={(r) =>
				navigate({
					to: "/database/performance/shape",
					search: { rt: r.resourceType, params: r.params },
				})
			}
			emptyState={
				<div className="flex items-center justify-center py-8 text-text-secondary">
					No searches recorded for this resource type.
				</div>
			}
		/>
	);
}
