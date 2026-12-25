import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
	Tag,
} from "@health-samurai/react-components";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import type { ExplainResult } from "../../../api/performance";
import { formatDuration } from "../format";
import { formatPlanTree, summarizePlan } from "./plan";

function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex items-baseline gap-3">
			<span className="w-32 shrink-0 text-text-secondary">{label}</span>
			<div className="flex flex-wrap items-center gap-2">{children}</div>
		</div>
	);
}

/** What `_explain=analyze` says about one run of the example request. */
export function WhySlow({ result }: { result: ExplainResult }) {
	const summary = summarizePlan(result.plan);
	return (
		<div className="flex flex-col gap-4">
			<div>
				<div className="typo-page-header tabular-nums">
					{summary.rowsRead.toLocaleString()}
					<span className="text-text-secondary"> rows read / </span>
					{summary.rowsReturned.toLocaleString()}
					<span className="text-text-secondary"> returned</span>
				</div>
				<div className="text-text-secondary">
					Executed by Postgres in {formatDuration(summary.executionMs)}. The
					whole request takes longer: Aidbox also counts the total, builds the
					response and sends it over the network.
				</div>
			</div>
			<div className="flex flex-col gap-2">
				<Fact label="Access method">
					{summary.accessMethods.map((method) => (
						<Tag
							key={method}
							size="small"
							vibrance="subtle"
							color={method.includes("Seq Scan") ? "red" : "green"}
						>
							{method}
						</Tag>
					))}
				</Fact>
				<Fact label="Indexes used">
					{summary.indexes.length === 0 ? (
						<span className="text-text-warning-primary">No indexes used</span>
					) : (
						summary.indexes.map((name) => (
							<span key={name} className="font-mono">
								{name}
							</span>
						))
					)}
				</Fact>
				<Fact label="Sort">
					{summary.sort
						? `${summary.sort.method}, in ${summary.sort.space.toLowerCase()}`
						: "None"}
				</Fact>
			</div>
			<Collapsible>
				<CollapsibleTrigger className="group flex items-center gap-1 text-text-link cursor-pointer">
					<ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90" />
					Full plan
				</CollapsibleTrigger>
				<CollapsibleContent>
					<pre className="mt-2 p-3 rounded border border-border-secondary bg-bg-secondary typo-code overflow-auto">
						{formatPlanTree(result.plan[0].Plan)}
					</pre>
					<pre className="mt-2 p-3 rounded border border-border-secondary bg-bg-secondary typo-code overflow-auto whitespace-pre-wrap">
						{result.query[0]}
					</pre>
				</CollapsibleContent>
			</Collapsible>
		</div>
	);
}
