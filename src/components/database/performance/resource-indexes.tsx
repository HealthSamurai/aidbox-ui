import {
	Button,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
	Tag,
} from "@health-samurai/react-components";
import { useNavigate } from "@tanstack/react-router";
import {
	type IndexCandidate,
	paramRefKey,
	useIndexCandidates,
	useSearchParamDefs,
} from "../../../api/performance";
import { formatBytes } from "../../SearchParameter/format";
import type { SearchParamShape } from "../../SearchParameter/types";
import {
	bindIndexes,
	type DbIndex,
	indexKind,
	isUnused,
} from "./index-binding";
import { parseShapeKey, type ShapeCandidate, shapeCandidates } from "./shape";

/** Parameters every resource type has; they are not listed among its SearchParameters. */
const COMMON_PARAMS = ["_id", "_lastUpdated"];
const SHOWN_PARAMS = 6;

function ParamTags({ codes }: { codes: string[] }) {
	const rest = codes.length - SHOWN_PARAMS;
	return (
		<div className="flex flex-wrap items-center gap-1">
			{codes.slice(0, SHOWN_PARAMS).map((code) => (
				<Tag key={code} size="small" vibrance="subtle" color="gray">
					{code}
				</Tag>
			))}
			{rest > 0 && (
				<span className="text-text-secondary" title={codes.join(", ")}>
					+{rest} more
				</span>
			)}
		</div>
	);
}

function Marks({ index, unbound }: { index: DbIndex; unbound: boolean }) {
	return (
		<div className="flex flex-wrap gap-1">
			{index.building && (
				<Tag size="small" vibrance="subtle" color="blue">
					Building
				</Tag>
			)}
			{!index.valid && !index.building && (
				<Tag
					size="small"
					vibrance="subtle"
					color="red"
					title="Left by an interrupted build; queries cannot use it"
				>
					Invalid
				</Tag>
			)}
			{isUnused(index) && (
				<Tag
					size="small"
					vibrance="subtle"
					color="yellow"
					title="Postgres has never scanned this index"
				>
					Not used
				</Tag>
			)}
			{unbound && (
				<Tag
					size="small"
					vibrance="subtle"
					color="yellow"
					title="No search parameter of this resource type is served by this index, so FHIR search does not benefit from it"
				>
					No search parameter
				</Tag>
			)}
		</div>
	);
}

function ExistingIndexes({
	indexes,
	bound,
	matched,
}: {
	indexes: DbIndex[];
	bound: Map<string, string[]>;
	/** False until every search parameter has been matched; until then "unbound" is not known. */
	matched: boolean;
}) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Index</TableHead>
					<TableHead>Type</TableHead>
					<TableHead>Search parameters it serves</TableHead>
					<TableHead className="text-right">Scans</TableHead>
					<TableHead className="text-right">Size</TableHead>
					<TableHead>Notes</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{indexes.map((index) => {
					const codes = bound.get(index.name) ?? [];
					return (
						<TableRow key={index.name} title={index.definition}>
							<TableCell className="font-mono">{index.name}</TableCell>
							<TableCell>
								{index.is_unique ? "unique " : ""}
								{indexKind(index)}
							</TableCell>
							<TableCell>
								{codes.length > 0 ? (
									<ParamTags codes={codes} />
								) : (
									<span className="text-text-tertiary">
										{matched ? "None" : "…"}
									</span>
								)}
							</TableCell>
							<TableCell className="text-right tabular-nums">
								{index.scans.toLocaleString()}
							</TableCell>
							<TableCell className="text-right tabular-nums">
								{formatBytes(index.size_bytes)}
							</TableCell>
							<TableCell>
								<Marks
									index={index}
									unbound={matched && codes.length === 0 && !index.is_unique}
								/>
							</TableCell>
						</TableRow>
					);
				})}
			</TableBody>
		</Table>
	);
}

function MissingIndexes({
	missing,
	onOpen,
}: {
	missing: ShapeCandidate[];
	onOpen: (candidate: ShapeCandidate) => void;
}) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Missing index</TableHead>
					<TableHead>Would serve</TableHead>
					<TableHead />
				</TableRow>
			</TableHeader>
			<TableBody>
				{missing.map((c) => (
					<TableRow key={c.name}>
						<TableCell className="font-mono">{c.name}</TableCell>
						<TableCell>
							<ParamTags codes={c.covers} />
						</TableCell>
						<TableCell className="text-right">
							<Button variant="link" size="small" onClick={() => onOpen(c)}>
								Open the slowest search
							</Button>
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

/** Expanded row of the resources table: real indexes bound to search parameters, then missing ones. */
export function ResourceIndexes({
	resourceType,
	indexes,
	shapes,
}: {
	resourceType: string;
	indexes: DbIndex[];
	/** Recorded shapes of this resource type, slowest first. */
	shapes: SearchParamShape[];
}) {
	const navigate = useNavigate();
	const defs = useSearchParamDefs(resourceType).data;
	const usedKeys = [...new Set(shapes.flatMap((s) => s.search_params))];
	const usedCodes = usedKeys.flatMap((key) => parseShapeKey(key).code ?? []);
	const codes = defs
		? [...new Set([...Object.keys(defs), ...COMMON_PARAMS, ...usedCodes])]
		: [];
	const candidates = useIndexCandidates(
		codes.map((code) => ({ resourceType, code })),
	);
	const byCode = new Map<string, IndexCandidate[]>();
	for (const code of codes) {
		const list = candidates.get(paramRefKey({ resourceType, code }));
		if (list) byCode.set(code, list);
	}
	const matched = defs !== undefined && byCode.size === codes.length;

	const missing = shapeCandidates(usedKeys, (code) => byCode.get(code)).filter(
		(c) => !c.exists && !c.building,
	);
	const openSlowestShape = (candidate: ShapeCandidate) => {
		const shape = shapes.find((s) =>
			s.search_params.some((key) => candidate.covers.includes(key)),
		);
		if (shape)
			navigate({
				to: "/database/performance/shape",
				search: { rt: resourceType, params: shape.search_params },
			});
	};

	return (
		<div className="flex flex-col gap-3 px-4 py-3 bg-bg-secondary">
			{!matched && (
				<span className="text-text-secondary">
					Matching indexes to search parameters: {byCode.size} of{" "}
					{defs ? codes.length : "…"}
				</span>
			)}
			<ExistingIndexes
				indexes={indexes}
				bound={bindIndexes(indexes, byCode)}
				matched={matched}
			/>
			{missing.length > 0 && (
				<MissingIndexes missing={missing} onOpen={openSlowestShape} />
			)}
			{matched && usedKeys.length > 0 && missing.length === 0 && (
				<span className="text-text-secondary">
					Every search parameter seen in the statistics has its indexes.
				</span>
			)}
		</div>
	);
}
