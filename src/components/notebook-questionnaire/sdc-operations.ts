import type { AidboxClientR5 } from "@aidbox-ui/AidboxClient";
import { resourceOf } from "@aidbox-ui/components/Forms/api/resource-error";
import type {
	Bundle,
	OperationOutcome,
	Questionnaire,
	QuestionnaireResponse,
} from "@aidbox-ui/fhir-types/hl7-fhir-r4-core/index";

/** A resource of this box, as `$populate` takes a subject or a launch context. */
export type ContextReference = { resourceType: string; id: string };

type ParametersPart = {
	name: string;
	resource?: unknown;
	valueString?: string;
	valueReference?: { reference: string };
	part?: ParametersPart[];
};

type Parameters = { resourceType: "Parameters"; parameter?: ParametersPart[] };

const referenceTo = (resource: ContextReference) => ({
	reference: `${resource.resourceType}/${resource.id}`,
});

function issuesOf(parameters: Parameters) {
	const outcome = parameters.parameter?.find(
		(parameter) => parameter.name === "issues",
	)?.resource as
		| (OperationOutcome & { issues?: OperationOutcome["issue"] })
		| undefined;
	// Aidbox names the list `issues`.
	return outcome?.issue ?? outcome?.issues ?? [];
}

/** The whole resource: a search picker holds only some of its elements. */
function read(client: AidboxClientR5, resource: ContextReference) {
	return resourceOf(
		client.request<Record<string, unknown>>({
			method: "GET",
			url: `/fhir/${resource.resourceType}/${encodeURIComponent(resource.id)}`,
		}),
		`Could not load ${resource.resourceType}/${resource.id}`,
	);
}

/**
 * `$populate`: the form's answers prefilled from the subject and the launch
 * contexts, keyed by the context name the Questionnaire declares. The
 * contexts go as resources: Aidbox does not resolve a context reference, so
 * `%patient.name` would be empty.
 */
export async function populate(
	client: AidboxClientR5,
	questionnaire: Questionnaire,
	subject: ContextReference | undefined,
	contexts: Record<string, ContextReference>,
) {
	const loaded = await Promise.all(
		Object.entries(contexts).map(
			async ([name, resource]) => [name, await read(client, resource)] as const,
		),
	);
	const parameter: ParametersPart[] = [
		{ name: "questionnaire", resource: questionnaire },
		...(subject
			? [{ name: "subject", valueReference: referenceTo(subject) }]
			: []),
		...loaded.map(([name, resource]) => ({
			name: "context",
			part: [
				{ name: "name", valueString: name },
				{ name: "content", resource },
			],
		})),
	];
	const result = await resourceOf(
		client.request<Parameters>({
			method: "POST",
			url: "/fhir/Questionnaire/$populate",
			body: JSON.stringify({ resourceType: "Parameters", parameter }),
		}),
		"Could not populate the form",
	);
	return {
		response: result.parameter?.find(
			(parameter) => parameter.name === "response",
		)?.resource as QuestionnaireResponse | undefined,
		issues: issuesOf(result),
	};
}

/**
 * `$extract`: the transaction Bundle the answers turn into. Nothing is
 * written; the Bundle is only returned.
 */
export async function extract(
	client: AidboxClientR5,
	questionnaire: Questionnaire,
	response: QuestionnaireResponse,
) {
	const result = await resourceOf(
		client.request<Bundle | Parameters>({
			method: "POST",
			url: "/fhir/QuestionnaireResponse/$extract",
			body: JSON.stringify({
				resourceType: "Parameters",
				parameter: [
					{ name: "questionnaire-response", resource: response },
					{ name: "questionnaire", resource: questionnaire },
				],
			}),
		}),
		"Could not extract the response",
	);
	if (result.resourceType !== "Parameters")
		return { bundle: result, issues: [] };
	return {
		bundle: result.parameter?.find((parameter) => parameter.name === "return")
			?.resource as Bundle | undefined,
		issues: issuesOf(result),
	};
}
