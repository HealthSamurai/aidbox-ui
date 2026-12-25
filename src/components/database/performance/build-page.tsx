import {
	Button,
	CopyIcon,
	Progress,
	Tag,
} from "@health-samurai/react-components";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useCallback, useEffect } from "react";
import { useAidboxClient } from "../../../AidboxClient";
import { useAnalyzeTable } from "../../../api/database";
import {
	type BuildProgress,
	fetchSearchShapes,
	type IndexBuildStatus,
	type IndexState,
	invalidateBuildStatus,
	invalidateIndexQueries,
	PERFORMANCE_KEY,
	useExplain,
	useIndexBuildStatus,
	useRunSearch,
} from "../../../api/performance";
import { formatBytes } from "../../SearchParameter/format";
import { formatDuration } from "../format";
import { DropIndex, LoadComparison } from "./build-results";
import { type BuildRecord, useBuildRecords } from "./build-store";
import { type PlanSummary, summarizePlan } from "./plan";
import { formatShape } from "./shape";

/** The async request answers before Postgres starts the build, so "nothing yet" is normal for a while. */
const START_GRACE_MS = 30_000;

type BuildPhase = "starting" | "building" | "done" | "invalid" | "absent";

function buildPhase(
	status: IndexBuildStatus | undefined,
	record: BuildRecord | undefined,
): BuildPhase {
	if (!status) return "starting";
	if (status.progress) return "building";
	if (status.index?.valid) return "done";
	if (status.index) return "invalid";
	// An index that was seen built and is gone now was dropped, however recently it was started.
	const justStarted =
		record &&
		!record.builtAt &&
		status.checkedAt - Date.parse(record.startedAt) < START_GRACE_MS;
	return justStarted ? "starting" : "absent";
}

function formatElapsed(seconds: number): string {
	const s = Math.round(seconds);
	return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="px-6 py-4 border-b border-border-secondary">
			<h2 className="typo-label text-text-primary mb-3">{title}</h2>
			{children}
		</section>
	);
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex items-baseline gap-3">
			<span className="w-36 shrink-0 text-text-secondary">{label}</span>
			<div className="flex items-center gap-2">{children}</div>
		</div>
	);
}

/** Share of the current phase that is done, null when Postgres reports no counters for it. */
function phasePercent(p: BuildProgress): number | null {
	if (p.blocks_total > 0) return (p.blocks_done / p.blocks_total) * 100;
	if (p.tuples_total > 0) return (p.tuples_done / p.tuples_total) * 100;
	return null;
}

function Building({ progress }: { progress: BuildProgress }) {
	const percent = phasePercent(progress);
	return (
		<Section title="Building">
			<div className="flex flex-col gap-3 max-w-2xl">
				<div className="flex items-baseline justify-between">
					<span>{progress.phase}</span>
					<span className="tabular-nums text-text-secondary">
						{percent == null ? "" : `${percent.toFixed(0)}% of this phase · `}
						{formatElapsed(progress.elapsed_s)}
					</span>
				</div>
				<Progress value={percent ?? 0} />
				<span className="text-text-secondary">
					Writes to the table are not blocked. To stop the build, cancel process{" "}
					<span className="font-mono">{progress.pid}</span> in{" "}
					<Link
						to="/database"
						search={{ tab: "queries" }}
						className="text-text-link hover:underline"
					>
						Running queries
					</Link>
					.
				</span>
			</div>
		</Section>
	);
}

function InvalidIndex({
	index,
	record,
}: {
	index: string;
	/** Known when the build was started from this browser; then the index can be dropped here. */
	record: BuildRecord | undefined;
}) {
	const dropSql = `DROP INDEX CONCURRENTLY IF EXISTS "${index}";`;
	return (
		<Section title="Build did not finish">
			<p className="text-text-warning-primary mb-3">
				Postgres has an INVALID index with this name: the build was cancelled or
				failed. It is not used by queries but still slows down writes. Drop it
				before building again.
			</p>
			<div className="flex items-center gap-2">
				<pre className="p-3 rounded border border-border-secondary bg-bg-secondary typo-code">
					{dropSql}
				</pre>
				<CopyIcon text={dropSql} tooltipText="Copy SQL" />
			</div>
			{record && (
				<div className="mt-3">
					<DropIndex record={record} />
				</div>
			)}
		</Section>
	);
}

function Checks({
	state,
	record,
}: {
	state: IndexState;
	record: BuildRecord | undefined;
}) {
	const analyze = useAnalyzeTable();
	const queryClient = useQueryClient();
	const buildSeconds =
		record?.builtAt &&
		(Date.parse(record.builtAt) - Date.parse(record.startedAt)) / 1000;
	return (
		<Section title="Index is ready">
			<div className="flex flex-col gap-2">
				<Fact label="Valid">
					<Tag size="small" vibrance="subtle" color="green">
						Yes
					</Tag>
				</Fact>
				{buildSeconds ? (
					<Fact label="Built in">about {formatElapsed(buildSeconds)}</Fact>
				) : null}
				<Fact label="Size">{formatBytes(state.size_bytes)}</Fact>
				<Fact label="Scans">{state.scans.toLocaleString()}</Fact>
				<Fact label="Table analyzed">
					{state.analyzed_at
						? new Date(state.analyzed_at).toLocaleString()
						: "never"}
					<Button
						variant="secondary"
						size="small"
						disabled={analyze.isPending}
						onClick={() =>
							analyze.mutate(
								{ schema: "public", table: state.table_name },
								{ onSuccess: () => invalidateBuildStatus(queryClient) },
							)
						}
					>
						{analyze.isPending ? "Analyzing…" : "ANALYZE"}
					</Button>
				</Fact>
			</div>
		</Section>
	);
}

const COMPARED: { label: string; value: (s: PlanSummary) => ReactNode }[] = [
	{ label: "Rows read", value: (s) => s.rowsRead.toLocaleString() },
	{ label: "Rows returned", value: (s) => s.rowsReturned.toLocaleString() },
	{ label: "Execution time", value: (s) => formatDuration(s.executionMs) },
	{ label: "Access method", value: (s) => s.accessMethods.join(", ") },
	{
		label: "Indexes used",
		value: (s) => (s.indexes.length ? s.indexes.join(", ") : "none"),
	},
];

/** `1,520× faster`, or null when there is nothing to boast about. */
function speedUp(before: PlanSummary | null, after: PlanSummary | undefined) {
	if (!before?.executionMs || !after?.executionMs) return null;
	const ratio = before.executionMs / after.executionMs;
	if (ratio < 1.05) return null;
	const times =
		ratio < 10 ? ratio.toFixed(1) : Math.round(ratio).toLocaleString();
	return `${times}× faster`;
}

function BeforeAfter({
	record,
	after,
	running,
	error,
	onRun,
}: {
	record: BuildRecord;
	after: PlanSummary | undefined;
	running: boolean;
	error: Error | null;
	onRun: () => void;
}) {
	const faster = speedUp(record.before, after);
	return (
		<Section title="Example request, before and after">
			{faster && (
				<div className="typo-page-header text-text-success-primary mb-2">
					{faster}
				</div>
			)}
			<div className="font-mono mb-3">GET {record.searchPath}</div>
			<div className="grid grid-cols-[10rem_1fr_1fr] gap-x-6 gap-y-2 max-w-3xl">
				<span />
				<span className="text-text-secondary">Before</span>
				<span className="text-text-secondary">After</span>
				{COMPARED.map(({ label, value }) => (
					<div key={label} className="contents">
						<span className="text-text-secondary">{label}</span>
						<span className="tabular-nums">
							{record.before ? value(record.before) : "not measured"}
						</span>
						<span className="tabular-nums">{after ? value(after) : "…"}</span>
					</div>
				))}
			</div>
			{error && (
				<div className="mt-3 text-text-error-primary">{error.message}</div>
			)}
			<Button
				className="mt-4"
				variant="secondary"
				disabled={running}
				onClick={onRun}
			>
				{running ? "Running…" : "Run again"}
			</Button>
		</Section>
	);
}

export function BuildPage({ index }: { index: string }) {
	const client = useAidboxClient();
	const queryClient = useQueryClient();
	const { records, save } = useBuildRecords();
	const record = records[index];
	const status = useIndexBuildStatus(index).data;
	const phase = buildPhase(status, record);
	const explain = useExplain();
	const search = useRunSearch();
	const { mutate: runExplain, isIdle: neverExplained } = explain;
	const { mutate: runSearch } = search;

	// First sight of the finished index: remember when, and the statistics as of that moment.
	// A query rather than an effect, so that re-renders cannot record it twice.
	useQuery({
		queryKey: [...PERFORMANCE_KEY, "built", index],
		enabled: phase === "done" && !!record && !record.builtAt,
		staleTime: Number.POSITIVE_INFINITY,
		queryFn: async () => {
			const builtAt = new Date().toISOString();
			const statsAtBuilt = await fetchSearchShapes(client);
			if (record) save({ ...record, builtAt, statsAtBuilt });
			invalidateIndexQueries(queryClient);
			return builtAt;
		},
	});

	// The plan comes from `_explain`; the same request is also sent as an ordinary search,
	// because only those are counted in the statistics the "real searches" table reads.
	const runExample = useCallback(
		(path: string) => {
			runExplain(path);
			runSearch(path);
		},
		[runExplain, runSearch],
	);

	// Wait for `builtAt`: a search made before the statistics of that moment are saved would not count as "after".
	const searchPath = record?.searchPath;
	const builtAt = record?.builtAt;
	useEffect(() => {
		if (phase === "done" && builtAt && searchPath && neverExplained)
			runExample(searchPath);
	}, [phase, builtAt, searchPath, neverExplained, runExample]);

	return (
		<div className="h-full overflow-auto typo-body">
			<header className="px-6 py-4 border-b border-border-secondary flex flex-col gap-2">
				<h1 className="typo-page-header font-mono">{index}</h1>
				{record && (
					<span className="text-text-secondary">
						Started from{" "}
						<Link
							to="/database/performance/shape"
							search={{ rt: record.resourceType, params: record.params }}
							className="font-mono text-text-link hover:underline"
						>
							{formatShape(record.resourceType, record.params)}
						</Link>
					</span>
				)}
			</header>
			{phase === "starting" && (
				<Section title="Building">
					<span className="text-text-secondary">
						Waiting for Postgres to start the build…
					</span>
				</Section>
			)}
			{status?.progress && <Building progress={status.progress} />}
			{phase === "invalid" && <InvalidIndex index={index} record={record} />}
			{phase === "absent" && (
				<Section title="No build">
					<span className="text-text-secondary">
						There is no index with this name and nothing is building it.{" "}
						<Link
							to="/database"
							search={{ tab: "performance" }}
							className="text-text-link hover:underline"
						>
							Back to Performance
						</Link>
					</span>
				</Section>
			)}
			{phase === "done" && status?.index && (
				<Checks state={status.index} record={record} />
			)}
			{phase === "done" && record?.searchPath && (
				<BeforeAfter
					record={record}
					after={explain.data ? summarizePlan(explain.data.plan) : undefined}
					running={explain.isPending || search.isPending}
					error={explain.error}
					onRun={() => record.searchPath && runExample(record.searchPath)}
				/>
			)}
			{phase === "done" && record && (
				<>
					<Section title="Real searches, before and after">
						<LoadComparison record={record} />
					</Section>
					<Section title="Rollback">
						<DropIndex record={record} />
					</Section>
				</>
			)}
		</div>
	);
}
