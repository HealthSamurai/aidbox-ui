import { useAidboxClient } from "@aidbox-ui/AidboxClient";
import * as ApiUtils from "@aidbox-ui/api/utils";
import type {
	Bundle,
	OperationOutcomeIssue,
	Questionnaire,
	QuestionnaireResponse,
} from "@aidbox-ui/fhir-types/hl7-fhir-r4-core/index";
import * as HSComp from "@health-samurai/react-components";
import { useMutation } from "@tanstack/react-query";
import { Eraser, PanelBottomClose, PanelBottomOpen } from "lucide-react";
import { useState } from "react";
import { CellActions, RunButton } from "./cell-actions";
import { Issues } from "./populate-panel";
import { extract } from "./sdc-operations";

export type ExtractResult = {
	bundle: Bundle | undefined;
	issues: OperationOutcomeIssue[];
};

/** The extract result kept in `cell.result`, or null for anything else. */
export function savedExtractResult(saved: unknown): ExtractResult | null {
	if (!saved || typeof saved !== "object" || !("extract" in saved)) return null;
	const value = (saved as { extract: unknown }).extract;
	if (!value || typeof value !== "object") return null;
	const { bundle, issues } = value as Partial<ExtractResult>;
	return {
		bundle: bundle?.resourceType === "Bundle" ? bundle : undefined,
		issues: Array.isArray(issues) ? issues : [],
	};
}

/**
 * `$extract` of the answers the form holds now: the transaction Bundle they
 * turn into, shown below. Nothing is written to the box. The last result is
 * kept with the notebook through `onResultChange`.
 */
export function ExtractPanel({
	questionnaire,
	getResponse,
	saved,
	onResultChange,
}: {
	questionnaire: Questionnaire;
	/** The response with the answers as they are in the form. */
	getResponse: () => QuestionnaireResponse;
	/** The result saved with the notebook, shown until the next run. */
	saved?: ExtractResult | null;
	/** Called with the new result to save, or null when it is cleared. */
	onResultChange?: (result: { extract: ExtractResult } | null) => void;
}) {
	const client = useAidboxClient();
	const [result, setResultState] = useState<ExtractResult | null>(
		saved ?? null,
	);
	const setResult = (next: ExtractResult | null) => {
		setResultState(next);
		onResultChange?.(next ? { extract: next } : null);
	};
	const run = useMutation({
		mutationFn: () => extract(client, questionnaire, getResponse()),
		onError: ApiUtils.onMutationError,
		onSuccess: setResult,
	});
	const entries = result?.bundle?.entry?.length ?? 0;
	const [collapsed, setCollapsed] = useState(false);

	return (
		<>
			<CellActions>
				{result && (
					<HSComp.Button
						variant="ghost"
						size="small"
						aria-label="Clear result"
						onClick={() => setResult(null)}
					>
						<Eraser />
						Clear result
					</HSComp.Button>
				)}
				<RunButton
					label="$extract"
					runningLabel="Extracting…"
					running={run.isPending}
					onClick={() => run.mutate()}
				/>
			</CellActions>
			{result && (
				<div className="border-t border-border-default">
					<div
						className={`flex h-10 items-center justify-between bg-bg-secondary pr-2 pl-4 ${collapsed ? "" : "border-b border-border-default"}`}
					>
						<span className="typo-label text-text-secondary">
							{`Bundle: ${entries} ${entries === 1 ? "entry" : "entries"}`}
						</span>
						<HSComp.Tooltip>
							<HSComp.TooltipTrigger asChild>
								<HSComp.Button
									variant="ghost"
									size="small"
									aria-label={collapsed ? "Restore" : "Collapse"}
									onClick={() => setCollapsed((value) => !value)}
								>
									{collapsed ? (
										<PanelBottomOpen className="h-4 w-4" />
									) : (
										<PanelBottomClose className="h-4 w-4" />
									)}
								</HSComp.Button>
							</HSComp.TooltipTrigger>
							<HSComp.TooltipContent align="end">
								{collapsed ? "Restore" : "Collapse"}
							</HSComp.TooltipContent>
						</HSComp.Tooltip>
					</div>
					{!collapsed && result.issues.length > 0 && (
						<div className="px-4 py-2">
							<Issues issues={result.issues} />
						</div>
					)}
					{!collapsed && (
						<div className="max-h-[400px] overflow-auto">
							<HSComp.CodeEditor
								readOnly
								currentValue={JSON.stringify(result.bundle ?? null, null, 2)}
								mode="json"
							/>
						</div>
					)}
				</div>
			)}
		</>
	);
}
