/** A node of `EXPLAIN (ANALYZE, FORMAT JSON)`; only the fields this page reads. */
export type PlanNode = {
	"Node Type": string;
	"Parallel Aware"?: boolean;
	"Relation Name"?: string;
	"Index Name"?: string;
	"Actual Rows"?: number;
	"Actual Loops"?: number;
	"Actual Total Time"?: number;
	"Rows Removed by Filter"?: number;
	"Rows Removed by Index Recheck"?: number;
	"Sort Method"?: string;
	"Sort Space Type"?: string;
	Plans?: PlanNode[];
};

export type ExplainPlan = [{ Plan: PlanNode; "Execution Time"?: number }];

export type PlanSummary = {
	rowsRead: number;
	rowsReturned: number;
	executionMs: number | null;
	/** Distinct ways the tables were read, e.g. `Parallel Seq Scan`, `Bitmap Heap Scan`. */
	accessMethods: string[];
	indexes: string[];
	/** Sort method and where it ran (`Memory` or `Disk`), null when the plan does not sort. */
	sort: { method: string; space: string } | null;
};

/** Nodes that read table rows. A Bitmap Index Scan only collects row ids for its Bitmap Heap Scan. */
const ROW_SOURCES = new Set([
	"Seq Scan",
	"Index Scan",
	"Index Only Scan",
	"Bitmap Heap Scan",
]);

function flatten(node: PlanNode): PlanNode[] {
	return [node, ...(node.Plans ?? []).flatMap(flatten)];
}

/** Postgres reports per-loop averages, so totals are multiplied by the loop count. */
function totalRows(node: PlanNode, perLoop: number | undefined): number {
	return Math.round((perLoop ?? 0) * (node["Actual Loops"] ?? 1));
}

function rowsRead(node: PlanNode): number {
	return (
		totalRows(node, node["Actual Rows"]) +
		totalRows(node, node["Rows Removed by Filter"]) +
		totalRows(node, node["Rows Removed by Index Recheck"])
	);
}

const nodeLabel = (node: PlanNode) =>
	`${node["Parallel Aware"] ? "Parallel " : ""}${node["Node Type"]}`;

export function summarizePlan(plan: ExplainPlan): PlanSummary {
	const root = plan[0].Plan;
	const nodes = flatten(root);
	const sources = nodes.filter((n) => ROW_SOURCES.has(n["Node Type"]));
	const sort = nodes.find((n) => n["Sort Method"]);
	return {
		rowsRead: sources.reduce((acc, n) => acc + rowsRead(n), 0),
		rowsReturned: totalRows(root, root["Actual Rows"]),
		executionMs: plan[0]["Execution Time"] ?? null,
		accessMethods: [...new Set(sources.map(nodeLabel))],
		indexes: [...new Set(nodes.flatMap((n) => n["Index Name"] ?? []))],
		sort: sort
			? {
					method: sort["Sort Method"] ?? "",
					space: sort["Sort Space Type"] ?? "",
				}
			: null,
	};
}

function nodeLine(node: PlanNode): string {
	const target = node["Index Name"]
		? ` using ${node["Index Name"]}`
		: node["Relation Name"]
			? ` on ${node["Relation Name"]}`
			: "";
	const rows = `rows=${totalRows(node, node["Actual Rows"]).toLocaleString()}`;
	const removed = totalRows(node, node["Rows Removed by Filter"]);
	const filtered = removed ? ` removed=${removed.toLocaleString()}` : "";
	const time = node["Actual Total Time"];
	const timing = time == null ? "" : ` time=${time.toFixed(1)}ms`;
	return `${nodeLabel(node)}${target}  (${rows}${filtered}${timing})`;
}

/** The plan as an indented tree, one line per node. */
export function formatPlanTree(node: PlanNode, depth = 0): string {
	const indent = depth === 0 ? "" : `${"   ".repeat(depth - 1)}-> `;
	return [
		`${indent}${nodeLine(node)}`,
		...(node.Plans ?? []).map((child) => formatPlanTree(child, depth + 1)),
	].join("\n");
}
