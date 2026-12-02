import { useAidboxClient } from "@aidbox-ui/AidboxClient";
import { resourceOf } from "@aidbox-ui/components/Forms/api/resource-error";
import { QuestionnairePreview } from "@aidbox-ui/components/Forms/questionnaire-preview";
import { useAnsweredQuestionnaire } from "@aidbox-ui/components/Forms/questionnaire-preview/response-preview";
import type {
	Bundle,
	Questionnaire,
	QuestionnaireResponse,
} from "@aidbox-ui/fhir-types/hl7-fhir-r4-core/index";
import * as HSComp from "@health-samurai/react-components";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ClipboardList } from "lucide-react";
import { useRef, useState } from "react";
import { NotebookResourcePicker } from "../notebook-resource-picker";
import type { Cell } from "../notebook-view";
import { CellActionsSlot } from "./cell-actions";
import { ExtractPanel, savedExtractResult } from "./extract-panel";
import { PopulatePanel } from "./populate-panel";

type Target =
	| { kind: "Questionnaire"; id?: string; url?: string }
	| { kind: "QuestionnaireResponse"; id: string };

/**
 * The cell names a form as `Questionnaire/<id>` or by canonical url, or a
 * filled-in form as `QuestionnaireResponse/<id>`.
 */
function parseReference(ref: string): Target | null {
	const value = ref.trim();
	if (!value) return null;
	const match = value.match(/^(Questionnaire|QuestionnaireResponse)\/(.+)$/);
	if (match?.[1] === "QuestionnaireResponse" && match[2])
		return { kind: "QuestionnaireResponse", id: match[2] };
	if (match?.[1] === "Questionnaire" && match[2])
		return { kind: "Questionnaire", id: match[2] };
	return { kind: "Questionnaire", url: value };
}

function useCellResource(target: Target | null) {
	const client = useAidboxClient();
	return useQuery<Questionnaire | QuestionnaireResponse | null>({
		queryKey: ["notebook-questionnaire-cell", target],
		enabled: !!target,
		staleTime: 60_000,
		queryFn: async () => {
			if (!target) return null;
			const id = target.id;
			if (id) {
				return resourceOf(
					client.request<Questionnaire | QuestionnaireResponse>({
						method: "GET",
						url: `/fhir/${target.kind}/${encodeURIComponent(id)}`,
					}),
					`Could not load ${target.kind}/${id}`,
				);
			}
			if (target.kind !== "Questionnaire") return null;
			const [url, version] = (target.url ?? "").split("|");
			const params: Array<[string, string]> = [["url", url ?? ""]];
			if (version) params.push(["version", version]);
			const bundle = await resourceOf(
				client.request<Bundle>({
					method: "GET",
					url: "/fhir/Questionnaire",
					params,
				}),
				"Could not load the questionnaire",
			);
			const found = bundle.entry?.[0]?.resource;
			return (found as Questionnaire | undefined) ?? null;
		},
	});
}

function Message({ children }: { children: string }) {
	return (
		<div className="px-3 py-3 typo-body-xs text-text-tertiary italic">
			{children}
		</div>
	);
}

function FormPreview({
	questionnaire,
	questionnaireResponse,
	onResponseChange,
	showResponse = true,
}: {
	questionnaire: Questionnaire;
	questionnaireResponse?: QuestionnaireResponse;
	onResponseChange?: (response: object) => void;
	/** The produced response below the form; off where it is the cell itself. */
	showResponse?: boolean;
}) {
	return (
		<QuestionnairePreview
			questionnaire={questionnaire}
			questionnaireResponse={questionnaireResponse}
			onResponseChange={onResponseChange}
			showResponse={showResponse}
			hideToolbar
			stacked
		/>
	);
}

/** A form to fill in, prefilled by `$populate` with the chosen parameters. */
function QuestionnaireForm({
	questionnaire,
}: {
	questionnaire: Questionnaire;
}) {
	const [populated, setPopulated] = useState<QuestionnaireResponse>();
	return (
		<>
			<PopulatePanel questionnaire={questionnaire} onPopulated={setPopulated} />
			<FormPreview
				questionnaire={questionnaire}
				questionnaireResponse={populated}
			/>
		</>
	);
}

function ResponseForm({
	response,
	savedResult,
	onResultChange,
}: {
	response: QuestionnaireResponse;
	/** The cell's saved `result`. */
	savedResult: unknown;
	onResultChange?: (result: unknown) => void;
}) {
	const query = useAnsweredQuestionnaire(response.questionnaire);
	// The form's current answers; extract reads them, nothing re-renders.
	const answers = useRef<object>(undefined);
	if (!response.questionnaire)
		return <Message>The response does not name its questionnaire.</Message>;
	if (query.isPending) return <HSComp.Skeleton className="m-3 h-40 rounded" />;
	if (query.isError) return <Message>{query.error.message}</Message>;
	if (!query.data)
		return (
			<Message>{`Questionnaire ${response.questionnaire} not found.`}</Message>
		);
	return (
		<>
			<FormPreview
				questionnaire={query.data}
				questionnaireResponse={response}
				onResponseChange={(value) => {
					answers.current = value;
				}}
			/>
			<ExtractPanel
				questionnaire={query.data}
				getResponse={() => ({
					...response,
					...(answers.current as QuestionnaireResponse | undefined),
					resourceType: "QuestionnaireResponse",
					id: response.id,
				})}
				saved={savedExtractResult(savedResult)}
				onResultChange={onResultChange}
			/>
		</>
	);
}

/**
 * A form in a notebook: a Questionnaire to fill in, or a QuestionnaireResponse
 * shown in its form. A form is prefilled by `$populate`, a response is
 * turned into resources by `$extract`; neither writes to the box.
 */
export function QuestionnaireCellView({
	cell,
	onValueChange,
	onResultChange,
	readOnly,
}: {
	cell: Cell;
	onValueChange?: (value: string) => void;
	/** Saves the cell's result (the last `$extract`) with the notebook. */
	onResultChange?: (result: unknown) => void;
	readOnly?: boolean;
}) {
	const editable = !(readOnly ?? !onValueChange);
	const ref = cell.value ?? "";
	const target = parseReference(ref);
	const query = useCellResource(target);
	const resource = query.data;
	const label =
		resource?.resourceType === "Questionnaire"
			? (resource.title ?? resource.name ?? resource.id)
			: resource
				? `QuestionnaireResponse/${resource.id}`
				: ref;
	const description =
		resource?.resourceType === "Questionnaire"
			? resource.description
			: resource?.questionnaire;

	const [actionsSlot, setActionsSlot] = useState<HTMLDivElement | null>(null);

	return (
		<CellActionsSlot.Provider value={actionsSlot}>
			<div className="group/cell -mx-3 mt-4 mb-4 rounded-lg border border-border-default bg-bg-primary overflow-hidden">
				<div className="flex items-center justify-between bg-bg-secondary pl-3 pr-4 border-b border-border-default h-10 gap-3">
					<div className="flex items-center gap-3 min-w-0">
						<span className="text-sm font-medium text-text-secondary w-[140px] shrink-0 flex items-center gap-1.5">
							<ClipboardList className="size-4" />
							Questionnaire
						</span>
						{editable && (
							<NotebookResourcePicker
								value=""
								onChange={(v) => {
									onValueChange?.(v);
									// A result of the previous resource no longer applies.
									if (cell.result != null) onResultChange?.(null);
								}}
								kinds={["Questionnaire", "QuestionnaireResponse"]}
								placeholder={ref ? "Change…" : "Select form or response…"}
								searchPlaceholder="Search form or response…"
								className={ref ? "max-w-[200px]" : "max-w-[500px]"}
							/>
						)}
					</div>
					<div ref={setActionsSlot} className="flex items-center gap-2" />
				</div>
				{ref && (
					<div className="px-3 py-2 border-b border-border-default flex flex-col gap-0.5">
						{query.isPending ? (
							<HSComp.Skeleton className="h-4 w-40 rounded" />
						) : resource?.id ? (
							<Link
								to="/resource/$resourceType/edit/$id"
								params={{
									resourceType: resource.resourceType,
									id: resource.id,
								}}
								search={{ tab: "edit", mode: "json", builderTab: "form" }}
								className="typo-body text-text-info-primary hover:underline truncate"
							>
								{label}
							</Link>
						) : (
							<span className="typo-body-xs text-text-tertiary truncate">
								Not found: {ref}
							</span>
						)}
						{description && (
							<span className="typo-body-xs text-text-secondary">
								{description}
							</span>
						)}
					</div>
				)}
				{resource?.resourceType === "Questionnaire" ? (
					<QuestionnaireForm questionnaire={resource} />
				) : resource?.resourceType === "QuestionnaireResponse" ? (
					<ResponseForm
						key={resource.id}
						response={resource}
						savedResult={cell.result}
						onResultChange={onResultChange}
					/>
				) : null}
			</div>
		</CellActionsSlot.Provider>
	);
}
