import { Button, Tag } from "@health-samurai/react-components";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useAidboxClient } from "../../../AidboxClient";
import {
	fetchSearchShapes,
	invalidateIndexQueries,
	paramRefKey,
	useExplain,
	useIndexCandidates,
	useSearchParamDefs,
	useSearchShapes,
} from "../../../api/performance";
import { onMutationError } from "../../../api/utils";
import { startIndexBuild } from "../../SearchParameter/create-index";
import type { SearchParamShape } from "../../SearchParameter/types";
import { sinceBuild, useBuildRecords } from "./build-store";
import { IndexCandidates } from "./candidates";
import {
	ExampleRequest,
	type ShapeRef,
	useExampleRequest,
} from "./example-request";
import { summarizePlan } from "./plan";
import { PreBuild } from "./pre-build";
import { ResetStats } from "./reset-stats";
import {
	formatShape,
	parseShapeKey,
	type ShapeCandidate,
	shapeCandidates,
} from "./shape";
import { MeanTime } from "./slow-searches";
import { WhySlow } from "./why-slow";

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="px-6 py-4 border-b border-border-secondary">
			<h2 className="typo-label text-text-primary mb-3">{title}</h2>
			{children}
		</section>
	);
}

/** Matches the statistics row of a shape. */
const isShape =
	({ resourceType, params }: ShapeRef) =>
	(s: SearchParamShape) =>
		s.resource_type === resourceType &&
		s.search_params.join("&") === params.join("&");

const paramCodes = (params: string[]) => [
	...new Set(params.flatMap((key) => parseShapeKey(key).code ?? [])),
];

function Header({
	resourceType,
	params,
	existingIndexes,
}: ShapeRef & { existingIndexes: string[] }) {
	const shapes = useSearchShapes().data ?? [];
	const { records } = useBuildRecords();
	const defs = useSearchParamDefs(resourceType).data ?? {};
	const stats = shapes.find(isShape({ resourceType, params }));
	const totalTime = shapes.reduce((acc, s) => acc + s.total_time_ms, 0);

	return (
		<header className="px-6 py-4 border-b border-border-secondary flex flex-col gap-3">
			<h1 className="typo-page-header font-mono">
				{formatShape(resourceType, params)}
			</h1>
			{stats && (
				<div className="flex gap-2">
					<Tag size="small" vibrance="subtle" color="gray">
						{stats.calls.toLocaleString()} calls
					</Tag>
					<Tag size="small" vibrance="subtle" color="gray">
						mean{" "}
						<MeanTime
							meanMs={stats.mean_time_ms}
							since={sinceBuild(stats, existingIndexes, records)}
						/>
					</Tag>
					<Tag size="small" vibrance="subtle" color="gray">
						{((stats.total_time_ms / totalTime) * 100).toFixed(1)}% of search
						time
					</Tag>
				</div>
			)}
			<div className="flex gap-2 text-text-secondary">
				Search parameters:
				{paramCodes(params).map((code) => {
					const id = defs[code]?.id;
					if (!id)
						return (
							<span key={code} className="font-mono">
								{code}
							</span>
						);
					return (
						<Link
							key={code}
							to="/resource/$resourceType/edit/$id"
							params={{ resourceType: "SearchParameter", id }}
							search={{ tab: "builder", mode: "json", builderTab: "form" }}
							className="font-mono text-text-link hover:underline"
						>
							{code}
						</Link>
					);
				})}
			</div>
		</header>
	);
}

function useShapeCandidates({ resourceType, params }: ShapeRef) {
	const byParam = useIndexCandidates(
		paramCodes(params).map((code) => ({ resourceType, code })),
	);
	return shapeCandidates(params, (code) =>
		byParam.get(paramRefKey({ resourceType, code })),
	);
}

function createHint(candidate: ShapeCandidate): string {
	if (candidate.building) return "This index is being built right now.";
	if (candidate.invalid)
		return "An INVALID index with this name is left from an interrupted build. Drop it before building again.";
	if (candidate.exists) return "This index already exists.";
	return "Runs exactly the SQL above. Writes to the table are not blocked while the index is built.";
}

const VIEW_LABEL = {
	building: "View build",
	invalid: "How to drop it",
	exists: "View index",
};

/** The one action on the selected candidate, right under its SQL: create it, or open what already is there. */
function CandidateAction({
	candidate,
	creating,
	onCreate,
	onView,
}: {
	candidate: ShapeCandidate;
	creating: boolean;
	onCreate: () => void;
	onView: () => void;
}) {
	const state = (["building", "invalid", "exists"] as const).find(
		(key) => candidate[key],
	);
	return (
		<div className="mt-4 flex items-center gap-3">
			{state ? (
				<Button variant="secondary" onClick={onView}>
					{VIEW_LABEL[state]}
				</Button>
			) : (
				<Button variant="primary" disabled={creating} onClick={onCreate}>
					<Play className="size-4" />
					{creating ? "Starting…" : "Create index"}
				</Button>
			)}
			<span className="text-text-secondary">{createHint(candidate)}</span>
		</div>
	);
}

export function ShapePage({ resourceType, params }: ShapeRef) {
	const shape = { resourceType, params };
	const client = useAidboxClient();
	const queryClient = useQueryClient();
	const navigate = useNavigate();
	const { save } = useBuildRecords();
	const request = useExampleRequest(shape);
	const explain = useExplain();
	const candidates = useShapeCandidates(shape);
	const stats = (useSearchShapes().data ?? []).find(isShape(shape));
	const [selectedName, setSelectedName] = useState<string>();
	const selected =
		candidates.find((c) => c.name === selectedName) ??
		candidates.find((c) => !c.exists) ??
		candidates[0];

	const openBuild = (index: string) =>
		navigate({ to: "/database/performance/build", search: { index } });

	const createIndex = useMutation({
		mutationFn: async (candidate: ShapeCandidate) => {
			// The "before" side of the before/after comparison: statistics as of this click.
			const statsBefore = await fetchSearchShapes(client);
			await startIndexBuild(client, candidate.definition);
			save({
				index: candidate.name,
				base: candidate.base,
				searchParam: paramCodes(candidate.covers)[0] ?? "",
				definition: candidate.definition,
				resourceType,
				params,
				searchPath: request.complete ? request.searchPath : null,
				startedAt: new Date().toISOString(),
				before: explain.data ? summarizePlan(explain.data.plan) : null,
				statsBefore,
			});
		},
		onSuccess: (_data, candidate) => {
			invalidateIndexQueries(queryClient);
			openBuild(candidate.name);
		},
		onError: onMutationError,
	});

	return (
		<div className="h-full overflow-auto typo-body">
			<Header
				resourceType={resourceType}
				params={params}
				existingIndexes={candidates.filter((c) => c.exists).map((c) => c.name)}
			/>
			<Section title="Example request">
				<ExampleRequest
					shape={shape}
					request={request}
					explaining={explain.isPending}
					onExplain={() => explain.mutate(request.searchPath)}
				/>
			</Section>
			{(explain.data || explain.error) && (
				<Section title="Why it is slow">
					{explain.error ? (
						<span className="text-text-error-primary">
							{explain.error.message}
						</span>
					) : (
						explain.data && <WhySlow result={explain.data} />
					)}
				</Section>
			)}
			<Section title="Index candidates">
				<IndexCandidates
					candidates={candidates}
					selected={selected}
					onSelect={setSelectedName}
				/>
				{selected && (
					<CandidateAction
						candidate={selected}
						creating={createIndex.isPending}
						onCreate={() => createIndex.mutate(selected)}
						onView={() => openBuild(selected.name)}
					/>
				)}
				{selected?.exists && <ResetStats shapes={stats ? [stats] : []} />}
			</Section>
			{selected && !selected.exists && (
				<Section title="Before you build">
					<PreBuild table={selected.base.toLowerCase()} />
				</Section>
			)}
		</div>
	);
}
