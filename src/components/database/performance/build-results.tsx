import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	Button,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@health-samurai/react-components";
import { useNavigate } from "@tanstack/react-router";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import {
	paramRefKey,
	useDropIndex,
	useIndexCandidates,
	useSearchShapes,
} from "../../../api/performance";
import { onError } from "../../../api/utils";
import type { SearchParamShape } from "../../SearchParameter/types";
import { formatCalls, formatDuration } from "../format";
import { type BuildRecord, callsSince, sameShape } from "./build-store";
import { ResetStats } from "./reset-stats";
import { formatShape, parseShapeKey, shapeCandidates } from "./shape";

/** How often the live statistics are re-read; Aidbox itself writes them once a minute. */
const STATS_POLL_MS = 15_000;

const shapeKey = (s: SearchParamShape) =>
	formatShape(s.resource_type, s.search_params);

/** Recorded shapes of the index's resource type that have a parameter this index serves. */
function useCoveredShapes(record: BuildRecord, shapes: SearchParamShape[]) {
	const ofType = shapes.filter((s) => s.resource_type === record.base);
	const codes = [
		...new Set(
			ofType.flatMap((s) =>
				s.search_params.flatMap((key) => parseShapeKey(key).code ?? []),
			),
		),
	];
	const byParam = useIndexCandidates(
		codes.map((code) => ({ resourceType: record.base, code })),
	);
	return ofType.filter((s) =>
		shapeCandidates(s.search_params, (code) =>
			byParam.get(paramRefKey({ resourceType: record.base, code })),
		).some((c) => c.name === record.index),
	);
}

/** Shapes recorded at Create and the ones seen only since: a shape stays listed after its statistics are reset. */
function knownShapes(record: BuildRecord, current: SearchParamShape[]) {
	return [
		...record.statsBefore,
		...current.filter((s) => !record.statsBefore.some((b) => sameShape(b, s))),
	];
}

type LoadRow = {
	shape: string;
	before: SearchParamShape | undefined;
	/** The shape in the statistics right now; undefined when it has none. */
	now: SearchParamShape | undefined;
	/** Calls and their mean time since the index was built. */
	after: { calls: number; meanMs: number } | null;
};

function toLoadRow(
	shape: SearchParamShape,
	current: SearchParamShape[],
	record: BuildRecord,
): LoadRow {
	const before = record.statsBefore.find((s) => sameShape(s, shape));
	const now = current.find((s) => sameShape(s, shape));
	// Until the end of the build is recorded there is no point to count "after" from.
	const after =
		now && record.statsAtBuilt ? callsSince(now, record.statsAtBuilt) : null;
	return { shape: shapeKey(shape), before, now, after };
}

const times = (ratio: number) => ratio.toFixed(ratio < 10 ? 1 : 0);

/** `12× faster`, `2.7× slower` or `no change`, for a row that has both sides. */
function change(row: LoadRow): { text: string; className: string } | null {
	if (!row.before || !row.after) return null;
	const ratio = row.before.mean_time_ms / row.after.meanMs;
	if (ratio >= 1.05)
		return {
			text: `${times(ratio)}× faster`,
			className: "text-text-success-primary",
		};
	if (ratio <= 0.95)
		return {
			text: `${times(1 / ratio)}× slower`,
			className: "text-text-warning-primary",
		};
	return { text: "no change", className: "text-text-secondary" };
}

/** Mean search time of every shape the index serves: before Create against calls made after the build. */
export function LoadComparison({ record }: { record: BuildRecord }) {
	const shapes = useSearchShapes(STATS_POLL_MS).data ?? [];
	const rows = useCoveredShapes(record, knownShapes(record, shapes)).map((s) =>
		toLoadRow(s, shapes, record),
	);
	return (
		<>
			<Table className="typo-code max-w-4xl">
				<TableHeader>
					<TableRow>
						<TableHead>Search shape</TableHead>
						<TableHead className="text-right">Before</TableHead>
						<TableHead className="text-right">After</TableHead>
						<TableHead className="text-right">Change</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.map((row) => (
						<TableRow key={row.shape}>
							<TableCell className="font-mono">{row.shape}</TableCell>
							<TableCell className="text-right tabular-nums">
								{row.before ? (
									<>
										{formatDuration(row.before.mean_time_ms)}
										<span className="text-text-secondary">
											{" "}
											· {formatCalls(row.before.calls)}
										</span>
									</>
								) : (
									"no calls"
								)}
							</TableCell>
							<TableCell className="text-right tabular-nums">
								{row.after ? (
									<>
										{formatDuration(row.after.meanMs)}
										<span className="text-text-secondary">
											{" "}
											· {formatCalls(row.after.calls)}
										</span>
									</>
								) : (
									<span className="text-text-secondary">waiting for calls</span>
								)}
							</TableCell>
							<TableCell
								className={`text-right tabular-nums ${change(row)?.className ?? ""}`}
							>
								{change(row)?.text}
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
			<p className="mt-3 text-text-secondary">
				Mean time of real searches. "Before" is the statistics at the moment
				Create was clicked, "After" counts only calls made since the build
				finished, the example request run from this page included. Aidbox counts
				successful searches only.
			</p>
			<ResetStats shapes={rows.flatMap((row) => row.now ?? [])} />
		</>
	);
}

/**
 * Rollback: drops the index without blocking writes, after a confirmation,
 * and returns to the search shape the index was created from.
 */
export function DropIndex({ record }: { record: BuildRecord }) {
	const [confirming, setConfirming] = useState(false);
	const drop = useDropIndex();
	const navigate = useNavigate();
	return (
		<>
			<Button
				variant="secondary"
				danger
				disabled={drop.isPending}
				onClick={() => setConfirming(true)}
			>
				<Trash2 className="size-4" />
				{drop.isPending ? "Dropping…" : "Drop index"}
			</Button>
			<AlertDialog open={confirming} onOpenChange={setConfirming}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Drop index</AlertDialogTitle>
					</AlertDialogHeader>
					<AlertDialogDescription>
						Drop index "{record.index}"? It is removed with DROP INDEX
						CONCURRENTLY, writes are not blocked. Searches that use it become
						slow again.
					</AlertDialogDescription>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							variant="primary"
							danger
							onClick={() =>
								// A promise, not mutate callbacks: this button leaves the page
								// as soon as the index is gone, and its callbacks with it.
								drop
									.mutateAsync({
										resourceType: record.base,
										searchParam: record.searchParam,
										index: record.index,
									})
									.then(
										() =>
											navigate({
												to: "/database/performance/shape",
												search: {
													rt: record.resourceType,
													params: record.params,
												},
											}),
										onError,
									)
							}
						>
							Drop index
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}
