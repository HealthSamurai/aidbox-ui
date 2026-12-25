import {
	Button,
	Combobox,
	Skeleton,
	Tile,
} from "@health-samurai/react-components";
import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import {
	type ParamRef,
	PERFORMANCE_KEY,
	paramRefKey,
	useDbIndexes,
	useIndexCandidates,
	useSearchShapes,
} from "../../../api/performance";
import { EmptyState } from "../../empty-state";
import { formatBytes } from "../../SearchParameter/format";
import type { SearchParamShape } from "../../SearchParameter/types";
import { useBuildRecords } from "./build-store";
import { isUnused } from "./index-binding";
import { Resources } from "./resources";
import {
	isSlowAndUncovered,
	type ShapeRow,
	SLOW_MEAN_MS,
	SlowSearches,
	shapeParamRefs,
	toShapeRow,
} from "./slow-searches";

/** Coverage costs one request per search parameter, so only the heaviest shapes are analysed. */
const TOP_SHAPES = 50;

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

function distinctParamRefs(shapes: SearchParamShape[]): ParamRef[] {
	const byKey = new Map<string, ParamRef>();
	for (const ref of shapes.flatMap(shapeParamRefs))
		byKey.set(paramRefKey(ref), ref);
	return [...byKey.values()];
}

function Summary({
	shapes,
	topRows,
}: {
	shapes: SearchParamShape[];
	topRows: ShapeRow[];
}) {
	const unused = useDbIndexes().data?.filter(isUnused);
	const totalTime = sum(shapes.map((s) => s.total_time_ms));
	const top5Time = sum(shapes.slice(0, 5).map((s) => s.total_time_ms));
	const top5Share = totalTime > 0 ? (top5Time / totalTime) * 100 : 0;
	const coverageLoading = topRows.some((r) => r.coverage === "loading");

	return (
		<div className="grid grid-cols-4 gap-4">
			<Tile
				size="free"
				label="Search shapes"
				value={shapes.length.toLocaleString()}
			>
				<span className="text-text-secondary">
					{sum(shapes.map((s) => s.calls)).toLocaleString()} calls
				</span>
			</Tile>
			<Tile size="free" label="Top 5 shapes" value={`${top5Share.toFixed(0)}%`}>
				<span className="text-text-secondary">of total search time</span>
			</Tile>
			<Tile
				size="free"
				label="Slow shapes without an index"
				value={
					coverageLoading ? "…" : topRows.filter(isSlowAndUncovered).length
				}
			>
				<span className="text-text-secondary">
					mean time from {SLOW_MEAN_MS} ms, top {TOP_SHAPES} shapes
				</span>
			</Tile>
			<Tile
				size="free"
				label="Unused indexes"
				value={unused ? unused.length : "…"}
			>
				<span className="text-text-secondary">
					{unused ? formatBytes(sum(unused.map((i) => i.size_bytes))) : "…"},
					never scanned
				</span>
			</Tile>
		</div>
	);
}

export function PerformanceTab() {
	const queryClient = useQueryClient();
	const [resourceType, setResourceType] = useState("");
	const shapesQuery = useSearchShapes();
	const shapes = shapesQuery.data ?? [];

	const topShapes = shapes.slice(0, TOP_SHAPES);
	const tableShapes = resourceType
		? shapes
				.filter((s) => s.resource_type === resourceType)
				.slice(0, TOP_SHAPES)
		: topShapes;
	const candidates = useIndexCandidates(
		distinctParamRefs([...topShapes, ...tableShapes]),
	);
	const totalTime = sum(shapes.map((s) => s.total_time_ms));
	const { records } = useBuildRecords();
	const toRow = (s: SearchParamShape) =>
		toShapeRow(s, totalTime, candidates, records);

	const resourceTypeOptions = useMemo(() => {
		const types = [
			...new Set((shapesQuery.data ?? []).map((s) => s.resource_type)),
		];
		return [
			{ value: "", label: "All resource types" },
			...types.sort().map((rt) => ({ value: rt, label: rt })),
		];
	}, [shapesQuery.data]);

	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: PERFORMANCE_KEY });

	const refreshButton = (
		<Button
			variant="secondary"
			onClick={refresh}
			disabled={shapesQuery.isFetching}
		>
			<RefreshCw className="size-4" />
			Refresh
		</Button>
	);

	if (shapesQuery.isLoading)
		return (
			<div className="p-4 space-y-2">
				<Skeleton className="h-6 w-full" />
				<Skeleton className="h-6 w-full" />
				<Skeleton className="h-6 w-full" />
			</div>
		);

	if (shapesQuery.isError)
		return (
			<EmptyState
				title="Could not load search statistics"
				description={shapesQuery.error.message}
				action={refreshButton}
			/>
		);

	if (shapes.length === 0)
		return (
			<EmptyState
				title="No search statistics yet"
				description="Statistics build up as FHIR searches run. Aidbox writes them once a minute; Refresh reads them right away."
				action={refreshButton}
			/>
		);

	return (
		<div className="h-full flex flex-col typo-body">
			<div className="flex items-center gap-3 px-4 py-3 border-b border-border-secondary">
				<Combobox
					options={resourceTypeOptions}
					value={resourceType}
					onValueChange={setResourceType}
					placeholder="All resource types"
					searchPlaceholder="Search resource types…"
					emptyText="No resource types found."
					className="w-fit shrink-0"
				/>
				{refreshButton}
				<span className="text-text-secondary">
					Collected since the last statistics reset. Successful searches only.
				</span>
			</div>
			<div className="flex-1 overflow-auto">
				<div className="p-4">
					<Summary shapes={shapes} topRows={topShapes.map(toRow)} />
				</div>
				<div className="px-4 pb-2 flex items-baseline gap-3">
					<h2 className="typo-label text-text-primary">Slow searches</h2>
					<span className="text-text-secondary">
						{tableShapes.length < TOP_SHAPES
							? "By total time"
							: `Top ${TOP_SHAPES} by total time`}
					</span>
				</div>
				<SlowSearches rows={tableShapes.map(toRow)} />
				<div className="px-4 pt-6 pb-2 flex items-baseline gap-3">
					<h2 className="typo-label text-text-primary">
						Resources and their indexes
					</h2>
					<span className="text-text-secondary">
						Largest first. Open a row to see which search parameters each index
						serves.
					</span>
				</div>
				<Resources shapes={shapes} resourceType={resourceType} />
			</div>
		</div>
	);
}
