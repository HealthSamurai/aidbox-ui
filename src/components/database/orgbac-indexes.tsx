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
	CodeEditor,
	toast,
} from "@health-samurai/react-components";
import { Play, Trash2 } from "lucide-react";
import { useState } from "react";
import {
	type OrgbacIndexRow,
	useCreateOrgbacIndex,
	useDropOrgbacIndex,
	useOrgbacIndexes,
	useResourceTypes,
} from "../../api/database";
import { defaultToastPlacement } from "../config";
import { DataTable } from "../data-table";
import type { ColumnDef } from "../data-table/types";
import { useOrgbacEnabled } from "../Forms/share/sharing";
import {
	formatBytes,
	formatCount,
	formatRelativeTime,
} from "../SearchParameter/format";
import { EM_DASH, tryFormatSql } from "./format";

/** Indexes for the OrgBAC filter on the resource type stored in `table`. */
export function OrgbacIndexes({ table }: { table: string }) {
	const { data: orgbacEnabled } = useOrgbacEnabled();
	const { data: resourceTypes } = useResourceTypes();
	const resourceType =
		(orgbacEnabled &&
			resourceTypes?.find((rt) => rt.toLowerCase() === table)) ||
		null;
	const { data: rows } = useOrgbacIndexes(resourceType);
	const create = useCreateOrgbacIndex();
	const drop = useDropOrgbacIndex();
	const [confirmDrop, setConfirmDrop] = useState<OrgbacIndexRow | null>(null);

	if (!resourceType || !rows?.length) return null;

	const pending = create.isPending || drop.isPending;

	const columns: ColumnDef<OrgbacIndexRow>[] = [
		{
			id: "name",
			header: "Name",
			minSize: 200,
			maxSize: 600,
			cell: (r) => <span className="font-mono">{r.name}</span>,
		},
		{
			id: "hit_calls",
			header: "OrgBAC calls",
			headerTooltip: `Searches on ${resourceType} inside an organization. Each one runs the OrgBAC filter.`,
			maxSize: 140,
			className: "text-right tabular-nums",
			cell: (r) => formatCount(r.hit_calls),
		},
		{
			id: "hit_last_used_at",
			header: "Last hit",
			maxSize: 160,
			cell: (r) =>
				r.hit_last_used_at ? formatRelativeTime(r.hit_last_used_at) : EM_DASH,
		},
		{
			id: "scans",
			header: "Scans",
			maxSize: 120,
			className: "text-right tabular-nums",
			cell: (r) => (r.exists ? formatCount(r.scans) : EM_DASH),
		},
		{
			id: "size_bytes",
			header: "Size",
			maxSize: 120,
			className: "text-right tabular-nums",
			cell: (r) => (r.exists ? formatBytes(r.size_bytes) : EM_DASH),
		},
		{
			id: "actions",
			header: <span className="sr-only">Actions</span>,
			fixedSize: 110,
			cell: (r) =>
				r.building ? (
					<Button variant="secondary" size="small" disabled>
						Building…
					</Button>
				) : r.exists ? (
					<Button
						variant="ghost"
						size="small"
						danger
						disabled={pending}
						onClick={() => setConfirmDrop(r)}
					>
						<Trash2 size={14} />
						Drop
					</Button>
				) : (
					<Button
						variant="primary"
						size="small"
						disabled={pending}
						onClick={() =>
							create.mutate(r, {
								onSuccess: () =>
									toast.success(
										"Index creation started",
										defaultToastPlacement,
									),
							})
						}
					>
						<Play size={14} />
						Create
					</Button>
				),
		},
	];

	return (
		<div className="pt-6">
			<div className="typo-label-xs text-text-tertiary uppercase mb-1 px-4">
				OrgBAC indexes
			</div>
			<div className="typo-body-sm text-text-secondary mb-2 px-4">
				Searches inside an organization filter {resourceType} by organization.
				Postgres uses an index for that filter only when both of these exist.
			</div>
			<DataTable<OrgbacIndexRow>
				data={rows}
				columns={columns}
				rowKey={(r) => r.name}
				resizable
				zebra={false}
				tableId="table-orgbac-indexes"
				renderExpandedRow={(r) => (
					<div className="h-32 border-t border-border-secondary">
						<CodeEditor
							readOnly
							mode="sql"
							currentValue={tryFormatSql(r.definition)}
						/>
					</div>
				)}
			/>

			<AlertDialog
				open={!!confirmDrop}
				onOpenChange={(o) => !o && setConfirmDrop(null)}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Drop OrgBAC index?</AlertDialogTitle>
					</AlertDialogHeader>
					<AlertDialogDescription>
						DROP INDEX CONCURRENTLY "{confirmDrop?.name}". Without it, searches
						inside an organization scan the whole {resourceType} table.
					</AlertDialogDescription>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							variant="primary"
							onClick={() => {
								if (confirmDrop)
									drop.mutate(confirmDrop, {
										onSuccess: (_d, r) =>
											toast.success(`Dropped ${r.name}`, defaultToastPlacement),
									});
								setConfirmDrop(null);
							}}
						>
							Drop
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
