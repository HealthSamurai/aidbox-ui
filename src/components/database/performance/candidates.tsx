import {
	CopyIcon,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
	Tag,
} from "@health-samurai/react-components";
import { formatBytes } from "../../SearchParameter/format";
import { formatStatement } from "../../SearchParameter/suggest-index";
import { EM_DASH } from "../format";
import type { ShapeCandidate } from "./shape";

function StatusTag({ candidate }: { candidate: ShapeCandidate }) {
	if (candidate.building)
		return (
			<Tag size="small" vibrance="subtle" color="blue">
				Building
			</Tag>
		);
	if (candidate.invalid)
		return (
			<Tag
				size="small"
				vibrance="subtle"
				color="red"
				title="Left by an interrupted build; queries cannot use it"
			>
				Invalid
			</Tag>
		);
	if (candidate.exists)
		return (
			<Tag size="small" vibrance="subtle" color="green">
				Exists
			</Tag>
		);
	return (
		<Tag size="small" vibrance="subtle" color="yellow">
			Missing
		</Tag>
	);
}

/** Index candidates of a shape; the selected one shows the exact SQL that Create would run. */
export function IndexCandidates({
	candidates,
	selected,
	onSelect,
}: {
	candidates: ShapeCandidate[];
	selected: ShapeCandidate | undefined;
	onSelect: (name: string) => void;
}) {
	if (candidates.length === 0)
		return (
			<span className="text-text-secondary">
				Aidbox suggests no indexes for the parameters of this shape.
			</span>
		);
	return (
		<div className="flex flex-col gap-4">
			<Table className="typo-code">
				<TableHeader>
					<TableRow>
						<TableHead>Index</TableHead>
						<TableHead>Covers</TableHead>
						<TableHead>Status</TableHead>
						<TableHead className="text-right">Size</TableHead>
						<TableHead className="text-right">Scans</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{candidates.map((c) => (
						<TableRow
							key={c.name}
							className={`cursor-pointer ${c.name === selected?.name ? "bg-bg-secondary" : ""}`}
							onClick={() => onSelect(c.name)}
						>
							<TableCell className="font-mono">
								{c.name}
								{c.existingName && c.existingName !== c.name && (
									<div className="text-text-secondary">
										exists as {c.existingName}
									</div>
								)}
							</TableCell>
							<TableCell>
								<div className="flex flex-wrap gap-1">
									{c.covers.map((key) => (
										<Tag key={key} size="small" vibrance="subtle" color="gray">
											{key}
										</Tag>
									))}
								</div>
							</TableCell>
							<TableCell>
								<StatusTag candidate={c} />
							</TableCell>
							<TableCell className="text-right tabular-nums">
								{c.exists ? formatBytes(c.size_bytes) : EM_DASH}
							</TableCell>
							<TableCell className="text-right tabular-nums">
								{c.exists ? c.scans.toLocaleString() : EM_DASH}
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
			{selected && (
				<div>
					<div className="flex items-center gap-2 mb-1 text-text-secondary">
						SQL for <span className="font-mono">{selected.name}</span>
						<CopyIcon text={selected.definition} tooltipText="Copy SQL" />
					</div>
					<pre className="p-3 rounded border border-border-secondary bg-bg-secondary typo-code overflow-auto">
						{formatStatement(selected.definition)}
					</pre>
				</div>
			)}
		</div>
	);
}
