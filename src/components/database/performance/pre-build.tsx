import type { ReactNode } from "react";
import {
	type PreBuildChecks,
	usePreBuildChecks,
} from "../../../api/performance";
import { formatBytes } from "../../SearchParameter/format";
import { formatRows } from "../format";

function Check({
	label,
	warning,
	children,
}: {
	label: string;
	warning?: boolean;
	children: ReactNode;
}) {
	return (
		<div className="flex items-baseline gap-3">
			<span className="w-40 shrink-0 text-text-secondary">{label}</span>
			<span className={warning ? "text-text-warning-primary" : undefined}>
				{children}
			</span>
		</div>
	);
}

const minutes = (seconds: number) => `${Math.ceil(seconds / 60)} min`;

function maintenance(checks: PreBuildChecks): string {
	if (checks.index_build_running)
		return "Another index is being built on this table; builds run one after another.";
	if (checks.vacuum_running)
		return "VACUUM is running on this table; the build will be slower.";
	return "None";
}

/** Read-only facts to look at before Create. They warn, they do not block. */
export function PreBuild({ table }: { table: string }) {
	const checks = usePreBuildChecks(table).data;
	if (checks === undefined)
		return <span className="text-text-secondary">Checking…</span>;
	if (checks === null)
		return (
			<span className="text-text-secondary">
				Table <span className="font-mono">{table}</span> was not found.
			</span>
		);
	return (
		<div className="flex flex-col gap-2">
			<Check label="Table">
				<span className="font-mono">{table}</span>, about{" "}
				{formatRows(checks.approx_rows)} rows, {formatBytes(checks.table_bytes)}
			</Check>
			<Check label="Long transactions" warning={checks.long_transactions > 0}>
				{checks.long_transactions === 0
					? "None"
					: `${checks.long_transactions} open for more than a minute, the longest for ${minutes(checks.longest_transaction_s)}. The build waits until they finish.`}
			</Check>
			<Check label="Replicas" warning={checks.max_replay_lag_s > 60}>
				{checks.replicas === 0
					? "None"
					: `${checks.replicas}, replay lag up to ${Math.round(checks.max_replay_lag_s)} s`}
			</Check>
			<Check
				label="Maintenance now"
				warning={checks.vacuum_running || checks.index_build_running}
			>
				{maintenance(checks)}
			</Check>
		</div>
	);
}
