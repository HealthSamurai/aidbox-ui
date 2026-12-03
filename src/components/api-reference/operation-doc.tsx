import {
	Button,
	cn,
	SegmentControl,
	Skeleton,
} from "@health-samurai/react-components";
import { Link } from "@tanstack/react-router";
import { ExternalLink, LockKeyholeOpen } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "../empty-state";
import {
	definitionTitle,
	matchDefinitions,
	type OperationDefinition,
	type OperationDefinitionSummary,
	type OperationParameter,
	useApiReference,
	useOperationDefinition,
	useOperationDefinitions,
} from "./api";
import { Markdown } from "./markdown";
import { type ApiOperation, type ApiVariant, findOperation } from "./model";
import {
	DefinitionParameterRows,
	ParameterSkeleton,
	ParamGroup,
	PathParameterRows,
} from "./parameters";
import { Section, TEXT_INSET } from "./parts";
import { pathParams } from "./request";
import { RequestLine, useRequestTemplate } from "./request-builder";

/** The page of a core FHIR R4 operation, e.g. operation-valueset-expand.html. */
function specificationPage(url: string | undefined): string | undefined {
	const id = /^http:\/\/hl7\.org\/fhir\/OperationDefinition\/([\w-]+)$/.exec(
		url ?? "",
	)?.[1];
	return id
		? `https://hl7.org/fhir/R4/operation-${id.toLowerCase()}.html`
		: undefined;
}

/** How a definition is told apart from the others of the same operation. */
function definitionLabel(
	definition: OperationDefinitionSummary,
	all: OperationDefinitionSummary[],
): string {
	const sameResources = all.filter(
		(other) => other.resource.join() === definition.resource.join(),
	);
	if (definition.resource.length > 0 && sameResources.length === 1)
		return definition.resource.join(", ");
	return definitionTitle(definition) ?? definition.id;
}

/**
 * The operation's section, whether it's served without authorization, and
 * where it's specified.
 */
function Meta({
	operation,
	endpoint,
	specUrl,
	definition,
}: {
	operation: ApiOperation;
	endpoint: ApiVariant;
	specUrl: string | undefined;
	definition: OperationDefinition | undefined;
}) {
	return (
		<div className="flex flex-wrap items-center gap-x-4 gap-y-1 typo-body-xs">
			<Link
				to="/api"
				search={{ tags: [operation.sectionId] }}
				className="text-text-info-primary hover:underline"
			>
				#{operation.sectionId}
			</Link>
			{endpoint.route.isPublic ? (
				<span className="inline-flex items-center gap-1 text-text-success-primary">
					<LockKeyholeOpen className="size-3.5" />
					Public
				</span>
			) : null}
			{specUrl ? (
				<a
					href={specUrl}
					target="_blank"
					rel="noopener noreferrer"
					className="inline-flex items-center gap-1 text-text-link hover:underline"
				>
					FHIR specification
					<ExternalLink className="size-3" />
				</a>
			) : null}
			{definition ? (
				<Link
					to="/resource/$resourceType/edit/$id"
					params={{ resourceType: "OperationDefinition", id: definition.id }}
					search={{ tab: "edit", mode: "json", builderTab: "code" }}
					className="text-text-link hover:underline"
				>
					OperationDefinition
				</Link>
			) : null}
		</div>
	);
}

function DefinitionError({ error }: { error: Error }) {
	return (
		<p className="typo-body text-text-error-primary">
			Couldn't load the OperationDefinition: {error.message}
		</p>
	);
}

function ParametersSection({
	endpoint,
	hasDefinition,
	definition,
	isLoading,
	error,
}: {
	endpoint: ApiVariant;
	hasDefinition: boolean;
	definition: OperationDefinition | undefined;
	isLoading: boolean;
	error: Error | null;
}) {
	const inPath = pathParams(endpoint.route).length > 0;
	if (!inPath && !hasDefinition) return null;
	const inputs = (definition?.parameter ?? []).filter(
		(parameter) => parameter.use === "in",
	);
	const viaQuery = endpoint.route.method === "GET";
	return (
		<Section title="Parameters">
			{inPath ? (
				<ParamGroup title="Path">
					<PathParameterRows variant={endpoint} />
				</ParamGroup>
			) : null}
			{!hasDefinition ? null : isLoading ? (
				<ParameterSkeleton />
			) : error ? (
				<DefinitionError error={error} />
			) : inputs.length > 0 ? (
				<ParamGroup
					title={viaQuery ? "Query" : "Body"}
					note={viaQuery ? undefined : "a Parameters resource"}
				>
					<DefinitionParameterRows parameters={inputs} />
				</ParamGroup>
			) : (
				<p className="typo-body text-text-tertiary">
					The operation takes no other parameters.
				</p>
			)}
		</Section>
	);
}

/**
 * A single `return` parameter of a resource type is the response body
 * itself; anything else comes in a Parameters resource.
 */
function responseNote(outputs: OperationParameter[]): string {
	const [only] = outputs;
	const bare =
		outputs.length === 1 &&
		only?.name === "return" &&
		/^[A-Z]/.test(only.type ?? "");
	return bare
		? `the ${only?.type} itself, not wrapped in Parameters`
		: "a Parameters resource";
}

function ResponseSection({
	definition,
}: {
	definition: OperationDefinition | undefined;
}) {
	const outputs = (definition?.parameter ?? []).filter(
		(parameter) => parameter.use === "out",
	);
	if (outputs.length === 0) return null;
	return (
		<Section title="Response">
			<ParamGroup title="Body" note={responseNote(outputs)}>
				<DefinitionParameterRows parameters={outputs} />
			</ParamGroup>
		</Section>
	);
}

/**
 * The documentation of one operation: the request to try as its heading,
 * what it does, and its parameters and response from the FHIR
 * OperationDefinition.
 */
function OperationDoc({
	operation,
	routeId,
	definitions,
}: {
	operation: ApiOperation;
	routeId: string;
	definitions: OperationDefinitionSummary[];
}) {
	const matching = operation.fhirOperation
		? matchDefinitions(operation.fhirOperation, definitions)
		: [];
	const [chosenId, setChosenId] = useState<string>();
	const selected = matching.find((item) => item.id === chosenId) ?? matching[0];
	const definitionQuery = useOperationDefinition(selected?.id);
	const definition = definitionQuery.data;
	// The route the page was opened with, e.g. an Organization-scoped one.
	const endpoint: ApiVariant = operation.endpoints.find(
		(item) => item.route.id === routeId,
	) ??
		operation.endpoints[0] ?? { kind: "aidbox", route: operation.primary };
	const request = useRequestTemplate(operation, endpoint, definition);
	const specUrl = operation.specUrl ?? specificationPage(selected?.url);

	return (
		<div className="h-full overflow-y-auto">
			<article className="mx-auto flex max-w-[990px] flex-col gap-12 px-8 pt-8 pb-24">
				<header className="flex flex-col gap-5">
					<RequestLine request={request} />
					<div className={cn("flex flex-col gap-3", TEXT_INSET)}>
						{operation.summary ? (
							<p className="text-[15px] leading-6 text-text-primary">
								{operation.summary}
							</p>
						) : null}
						{matching.length > 1 && selected ? (
							<div className="flex flex-wrap items-center gap-3">
								<span className="typo-body text-text-secondary">
									Defined for
								</span>
								<SegmentControl
									value={selected.id}
									onValueChange={setChosenId}
									items={matching.map((item) => ({
										value: item.id,
										label: definitionLabel(item, matching),
									}))}
								/>
							</div>
						) : null}
						{selected && definitionQuery.isLoading ? (
							<div className="flex flex-col gap-2">
								<Skeleton className="h-4 w-full" />
								<Skeleton className="h-4 w-2/3" />
							</div>
						) : definition?.description || definition?.comment ? (
							<div className="flex flex-col gap-2 typo-body text-text-primary">
								{definition.description ? (
									<Markdown text={definition.description} />
								) : null}
								{definition.comment ? (
									<Markdown text={definition.comment} />
								) : null}
							</div>
						) : null}
						<Meta
							operation={operation}
							endpoint={endpoint}
							specUrl={specUrl}
							definition={definition}
						/>
					</div>
				</header>
				<ParametersSection
					endpoint={endpoint}
					hasDefinition={selected !== undefined}
					definition={definition}
					isLoading={definitionQuery.isLoading}
					error={definitionQuery.error}
				/>
				<ResponseSection definition={definition} />
			</article>
		</div>
	);
}

function DocSkeleton() {
	return (
		<div className="mx-auto flex max-w-[990px] flex-col gap-5 px-8 pt-8">
			<Skeleton className="h-14 w-full rounded-xl" />
			<div className={cn("flex flex-col gap-3", TEXT_INSET)}>
				<Skeleton className="h-5 w-2/3" />
				<Skeleton className="h-4 w-48" />
			</div>
		</div>
	);
}

/** The page of one operation; any of its routes' ids opens it. */
export function ApiOperationPage({ operationId }: { operationId: string }) {
	const { reference, isLoading, error, refetch } = useApiReference();
	const definitions = useOperationDefinitions();
	if (isLoading) return <DocSkeleton />;
	if (error || !reference) {
		return (
			<EmptyState
				title="Couldn't load the routing table"
				description={
					error
						? `GET /$routes failed: ${error.message}`
						: "GET /$routes returned nothing."
				}
				action={
					<Button variant="secondary" onClick={refetch}>
						Try again
					</Button>
				}
			/>
		);
	}
	const found = findOperation(reference.operations, operationId);
	if (!found) {
		return (
			<EmptyState
				title="Operation not found"
				description={`No route has the id ${operationId}. The App or the Operation resource that defined it may have been removed.`}
				action={
					<Button variant="secondary" asChild>
						<Link to="/api">All operations</Link>
					</Button>
				}
			/>
		);
	}
	return (
		<OperationDoc
			key={found.operation.key}
			operation={found.operation}
			routeId={operationId}
			definitions={definitions.data ?? []}
		/>
	);
}
