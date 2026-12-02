import { useAidboxClient } from "@aidbox-ui/AidboxClient";
import * as ApiUtils from "@aidbox-ui/api/utils";
import {
	fillPatientFromSubject,
	getLaunchContextDefinitions,
} from "@aidbox-ui/components/Forms/form-dialog-fields";
import {
	type AidboxSearchResource,
	formatAidboxReferenceLabel,
	formatEncounterLabel,
	formatPatientLabel,
	searchAidboxReferenceResources,
	useEncounters,
	usePatients,
} from "@aidbox-ui/components/Forms/share/api";
import { ResourceSearchSelect } from "@aidbox-ui/components/Forms/share/resource-search-select";
import type {
	Encounter,
	OperationOutcomeIssue,
	Patient,
	Questionnaire,
	QuestionnaireResponse,
} from "@aidbox-ui/fhir-types/hl7-fhir-r4-core/index";
import * as HSComp from "@health-samurai/react-components";
import { useMutation, useQueries } from "@tanstack/react-query";
import { Eraser } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { CellActions, RunButton } from "./cell-actions";
import { type ContextReference, populate } from "./sdc-operations";

function Field({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex min-w-0 flex-col gap-0.5">
			<span className="typo-label-tiny uppercase tracking-wide text-text-tertiary">
				{label}
			</span>
			{children}
		</div>
	);
}

/** The trigger as narrow as the parameter inputs of an SQLQuery cell. */
const FIELD_TRIGGER =
	"h-auto px-2 py-1 typo-code rounded border border-border-default bg-bg-primary font-normal shadow-none";

const asReference = (
	resource: { resourceType: string; id?: string } | null | undefined,
): ContextReference | undefined =>
	resource?.id
		? { resourceType: resource.resourceType, id: resource.id }
		: undefined;

export function Issues({ issues }: { issues: OperationOutcomeIssue[] }) {
	if (!issues.length) return null;
	return (
		<ul className="flex flex-col gap-0.5 typo-body-xs text-text-warning-primary">
			{issues.map((issue, index) => (
				// Issues have no identity of their own and never reorder.
				// biome-ignore lint/suspicious/noArrayIndexKey: see above
				<li key={index}>
					{issue.diagnostics ?? issue.details?.text ?? issue.code}
				</li>
			))}
		</ul>
	);
}

/**
 * `$populate` parameters for a form: the subject, the encounter and every
 * launch context the Questionnaire declares. Populate hands the prefilled
 * response to the form; Reset goes back to the empty form.
 */
export function PopulatePanel({
	questionnaire,
	onPopulated,
}: {
	questionnaire: Questionnaire;
	/** The prefilled response, or nothing after a reset. */
	onPopulated: (response: QuestionnaireResponse | undefined) => void;
}) {
	const client = useAidboxClient();
	const definitions = useMemo(
		() => getLaunchContextDefinitions(questionnaire),
		[questionnaire],
	);
	const [patientQuery, setPatientQuery] = useState("");
	const [patient, setPatient] = useState<Patient | null>(null);
	const [encounterQuery, setEncounterQuery] = useState("");
	const [encounter, setEncounter] = useState<Encounter | null>(null);
	const [contextQueryByName, setContextQueryByName] = useState<
		Record<string, string>
	>({});
	const [contextByName, setContextByName] = useState<
		Record<string, AidboxSearchResource | null>
	>({});
	const patients = usePatients(patientQuery);
	const encounters = useEncounters(encounterQuery);
	const contextQueries = useQueries({
		queries: definitions.map((definition) => ({
			queryKey: [
				"notebook-questionnaire-cell",
				"launch-context",
				definition.resourceType,
				contextQueryByName[definition.name] ?? "",
			],
			queryFn: ({ signal }: { signal: AbortSignal }) =>
				searchAidboxReferenceResources(
					client,
					definition.resourceType,
					contextQueryByName[definition.name] ?? "",
					signal,
				),
			placeholderData: (previous: AidboxSearchResource[] | undefined) =>
				previous,
			refetchOnWindowFocus: false,
			staleTime: 60_000,
		})),
	});
	const [issues, setIssues] = useState<OperationOutcomeIssue[]>([]);

	const run = useMutation({
		mutationFn: () => {
			const contexts: Record<string, ContextReference> = {};
			for (const [name, resource] of Object.entries(contextByName)) {
				const reference = asReference(resource);
				if (reference) contexts[name] = reference;
			}
			const encounterReference = asReference(encounter);
			if (encounterReference) contexts.encounter = encounterReference;
			return populate(client, questionnaire, asReference(patient), contexts);
		},
		onError: ApiUtils.onMutationError,
		onSuccess: (result) => {
			setIssues(result.issues);
			onPopulated(result.response);
		},
	});

	const reset = () => {
		setPatient(null);
		setEncounter(null);
		setContextByName({});
		setIssues([]);
		onPopulated(undefined);
	};

	const hasParameters =
		Boolean(patient || encounter) || Object.values(contextByName).some(Boolean);

	return (
		<>
			<CellActions>
				{hasParameters && (
					<HSComp.Button
						variant="ghost"
						size="small"
						aria-label="Reset parameters"
						onClick={reset}
						disabled={run.isPending}
					>
						<Eraser />
						Reset
					</HSComp.Button>
				)}
				<RunButton
					label="Populate"
					runningLabel="Populating…"
					running={run.isPending}
					onClick={() => run.mutate()}
				/>
			</CellActions>
			<div className="px-3 pt-2 pb-4 border-b border-border-default flex flex-col gap-1.5">
				<span className="typo-label-tiny uppercase tracking-wide text-text-tertiary">
					Parameters
				</span>
				<div className="grid grid-cols-3 gap-x-3 gap-y-1.5">
					<Field label="subject">
						<ResourceSearchSelect
							triggerClassName={FIELD_TRIGGER}
							items={patients.data ?? []}
							isLoading={patients.isLoading}
							getKey={(item) => item.id ?? ""}
							getLabel={(item) => formatPatientLabel(item)}
							onQueryChange={setPatientQuery}
							onSelect={(item) => {
								setPatient(item);
								setContextByName((current) =>
									fillPatientFromSubject(
										current,
										definitions,
										item as AidboxSearchResource,
									),
								);
							}}
							placeholder="Patient"
							searchPlaceholder="Search patients..."
							selectedItem={patient}
						/>
					</Field>
					<Field label="encounter">
						<ResourceSearchSelect
							triggerClassName={FIELD_TRIGGER}
							items={encounters.data ?? []}
							isLoading={encounters.isLoading}
							getKey={(item) => item.id ?? ""}
							getLabel={(item) => formatEncounterLabel(item)}
							onQueryChange={setEncounterQuery}
							onSelect={setEncounter}
							placeholder="Encounter"
							searchPlaceholder="Search encounters..."
							selectedItem={encounter}
						/>
					</Field>
					{definitions.map((definition, index) => (
						<Field key={definition.name} label={definition.name}>
							<ResourceSearchSelect
								triggerClassName={FIELD_TRIGGER}
								items={contextQueries[index]?.data ?? []}
								isLoading={contextQueries[index]?.isLoading ?? false}
								getKey={(item) => item.id ?? ""}
								getLabel={formatAidboxReferenceLabel}
								onQueryChange={(value) =>
									setContextQueryByName((current) => ({
										...current,
										[definition.name]: value,
									}))
								}
								onSelect={(item) =>
									setContextByName((current) => ({
										...current,
										[definition.name]: item,
									}))
								}
								placeholder={definition.resourceType}
								searchPlaceholder={`Search ${definition.resourceType}...`}
								selectedItem={contextByName[definition.name] ?? null}
							/>
						</Field>
					))}
				</div>
				<Issues issues={issues} />
			</div>
		</>
	);
}
