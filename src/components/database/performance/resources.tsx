import { Tag } from "@health-samurai/react-components";
import { useResourceTypes } from "../../../api/database";
import {
	type ResourceTable,
	useDbIndexes,
	useResourceTables,
} from "../../../api/performance";
import { DataTable } from "../../data-table";
import type { ColumnDef } from "../../data-table/types";
import { formatBytes } from "../../SearchParameter/format";
import type { SearchParamShape } from "../../SearchParameter/types";
import { formatRows } from "../format";
import { type DbIndex, isUnused } from "./index-binding";
import { ResourceIndexes } from "./resource-indexes";

type ResourceRow = ResourceTable & {
	resourceType: string;
	/** Indexes of the resource table and of its history table. */
	indexes: DbIndex[];
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function Issues({ indexes }: { indexes: DbIndex[] }) {
	const invalid = indexes.filter((i) => !i.valid && !i.building).length;
	const unused = indexes.filter(isUnused).length;
	const building = indexes.filter((i) => i.building).length;
	return (
		<div className="flex gap-1">
			{building > 0 && (
				<Tag size="small" vibrance="subtle" color="blue">
					{building} building
				</Tag>
			)}
			{invalid > 0 && (
				<Tag size="small" vibrance="subtle" color="red">
					{invalid} invalid
				</Tag>
			)}
			{unused > 0 && (
				<Tag size="small" vibrance="subtle" color="yellow">
					{unused} not used
				</Tag>
			)}
		</div>
	);
}

const COLUMNS: ColumnDef<ResourceRow>[] = [
	{
		id: "resource",
		header: "Resource type",
		minSize: 240,
		grow: true,
		cell: (r) => r.resourceType,
	},
	{
		id: "rows",
		header: "Rows",
		headerTooltip: "Estimate from the last ANALYZE",
		defaultSize: 110,
		className: "text-right tabular-nums",
		cell: (r) => formatRows(r.approx_rows),
	},
	{
		id: "table",
		header: "Table",
		defaultSize: 130,
		className: "text-right tabular-nums",
		cell: (r) => formatBytes(r.table_bytes),
	},
	{
		id: "history",
		header: "History",
		headerTooltip: "The _history table of this resource type",
		defaultSize: 130,
		className: "text-right tabular-nums",
		cell: (r) => formatBytes(r.history_bytes),
	},
	{
		id: "indexes",
		header: "Indexes",
		defaultSize: 200,
		cell: (r) =>
			`${r.indexes.length}, ${formatBytes(sum(r.indexes.map((i) => i.size_bytes)))}`,
	},
	{
		id: "issues",
		header: "Notes",
		defaultSize: 150,
		cell: (r) => <Issues indexes={r.indexes} />,
	},
];

/** One row per stored resource type, largest first; a row expands into its indexes. */
export function Resources({
	shapes,
	resourceType,
}: {
	/** Recorded search shapes, slowest first. */
	shapes: SearchParamShape[];
	/** Resource type filter of the tab; empty for all. */
	resourceType: string;
}) {
	const tables = useResourceTables().data;
	const types = useResourceTypes().data;
	const indexes = useDbIndexes().data;

	const typeOf = new Map((types ?? []).map((t) => [t.toLowerCase(), t]));
	const rows = (tables ?? [])
		.flatMap((t): ResourceRow[] => {
			const type = typeOf.get(t.table_name);
			if (!type || (resourceType && type !== resourceType)) return [];
			const ownTables = [t.table_name, `${t.table_name}_history`];
			return [
				{
					...t,
					resourceType: type,
					indexes: (indexes ?? []).filter((i) =>
						ownTables.includes(i.table_name),
					),
				},
			];
		})
		.sort((a, b) => b.table_bytes - a.table_bytes);

	return (
		<DataTable
			data={rows}
			columns={COLUMNS}
			rowKey={(r) => r.resourceType}
			loading={!tables || !types || !indexes}
			resizable
			tableId="database-performance-resources"
			renderExpandedRow={(r) => (
				<ResourceIndexes
					resourceType={r.resourceType}
					indexes={r.indexes}
					shapes={shapes.filter((s) => s.resource_type === r.resourceType)}
				/>
			)}
		/>
	);
}
