import {
	Button,
	cn,
	SegmentControl,
	Skeleton,
} from "@health-samurai/react-components";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, LockKeyholeOpen } from "lucide-react";
import { useState } from "react";
import { useResourceTypes } from "../../api/database";
import { EmptyState } from "../empty-state";
import {
	definitionTitle,
	matchDefinitions,
	type OperationDefinition,
	type OperationDefinitionSummary,
	type OperationLevel,
	type OperationParameter,
	useApiReference,
	useOperationDefinition,
	useOperationDefinitions,
} from "./api";
import { Markdown, MarkdownLinkBase } from "./markdown";
import {
	type ApiOperation,
	type ApiVariant,
	findOperation,
	tagsOf,
} from "./model";
import {
	DefinitionParameterRows,
	ParameterSkeleton,
	ParamGroup,
	PathParameterRows,
} from "./parameters";
import { Mono, Section, TEXT_INSET, TEXT_INSET_LEFT } from "./parts";
import { pathParams } from "./request";
import { RequestLine, useRequestTemplate } from "./request-builder";

const CORE_DEFINITION =
	/^http:\/\/hl7\.org\/fhir\/OperationDefinition\/([\w-]+)$/;

/** The release of the FHIR specification a core definition belongs to. */
function coreRelease(version: string | undefined): string {
	if (version?.startsWith("4.3")) return "R4B";
	if (version?.startsWith("5.")) return "R5";
	return "R4";
}

/** The page of a core FHIR operation, e.g. R4's operation-valueset-expand.html. */
function specificationPage(
	definition: { url?: string; version?: string } | undefined,
): string | undefined {
	const id = CORE_DEFINITION.exec(definition?.url ?? "")?.[1];
	return id
		? `https://hl7.org/fhir/${coreRelease(definition?.version)}/operation-${id.toLowerCase()}.html`
		: undefined;
}

/**
 * Where the relative links of a definition's Markdown lead: the release of
 * the specification a core definition belongs to, or the IG of another one,
 * whose canonical URLs start with the IG's.
 */
function linkBase(
	definition: { url?: string; version?: string } | undefined,
): string | undefined {
	const url = definition?.url;
	if (!url) return undefined;
	if (CORE_DEFINITION.test(url))
		return `https://hl7.org/fhir/${coreRelease(definition.version)}/`;
	const at = url.lastIndexOf("/OperationDefinition/");
	return at > 0 ? `${url.slice(0, at)}/` : undefined;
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
 * The operation's tags: its section and the module of the shown route, then
 * whether it's served without authorization.
 */
function Tags({
	operation,
	endpoint,
}: {
	operation: ApiOperation;
	endpoint: ApiVariant;
}) {
	return (
		<div className="flex flex-wrap items-center gap-x-4 gap-y-1 typo-body-xs">
			{tagsOf(operation, endpoint)
				.filter((tag) => tag !== "public")
				.map((tag) => (
					<Link
						key={tag}
						to="/api"
						search={{ tags: [tag] }}
						className="text-text-info-primary hover:underline"
					>
						#{tag}
					</Link>
				))}
			{endpoint.route.isPublic ? (
				<span className="inline-flex items-center gap-1 text-text-success-primary">
					<LockKeyholeOpen className="size-3.5" />
					Public
				</span>
			) : null}
		</div>
	);
}

/** A button that opens a page of another site in a new tab. */
function ExternalButton({ href, label }: { href: string; label: string }) {
	return (
		<Button variant="secondary" asChild>
			<a href={href} target="_blank" rel="noopener noreferrer">
				{label}
				<ArrowUpRight />
			</a>
		</Button>
	);
}

/**
 * Where the operation is documented and specified: its page in the Aidbox
 * documentation, the FHIR specification, the OperationDefinition resource.
 */
function References({
	docsUrl,
	specUrl,
	definitionId,
}: {
	docsUrl: string | undefined;
	specUrl: string | undefined;
	definitionId: string | undefined;
}) {
	if (!docsUrl && !specUrl && !definitionId) return null;
	return (
		<div className="ml-auto flex flex-wrap items-center gap-2">
			{docsUrl ? <ExternalButton href={docsUrl} label="Aidbox docs" /> : null}
			{specUrl ? <ExternalButton href={specUrl} label="FHIR spec" /> : null}
			{definitionId ? (
				<Button variant="secondary" asChild>
					<Link
						to="/resource/$resourceType/edit/$id"
						params={{ resourceType: "OperationDefinition", id: definitionId }}
						search={{ tab: "edit", mode: "json", builderTab: "code" }}
					>
						OperationDefinition
					</Link>
				</Button>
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

const PARAMETERS_SPEC = "https://hl7.org/fhir/R4/parameters.html";

/** The FHIR Parameters resource, linked to its page in the specification. */
function ParametersResource() {
	return (
		<a
			href={PARAMETERS_SPEC}
			target="_blank"
			rel="noopener noreferrer"
			className="font-(family-name:--font-family-mono) text-text-link hover:underline"
		>
			Parameters
		</a>
	);
}

/** "a ValueSet resource", "an OperationOutcome resource". */
function ResourceNote({ type }: { type: string }) {
	if (type === "Resource") return "a resource of any type";
	return (
		<>
			{/^[AEIOU]/.test(type) ? "an" : "a"} <Mono>{type}</Mono> resource
		</>
	);
}

type Overload = NonNullable<OperationDefinition["overload"]>[number];

/**
 * The definition's overloads: the parameters that go together, each set with
 * a comment on when to use it.
 */
function ParameterCombinations({ overloads }: { overloads: Overload[] }) {
	return (
		<ParamGroup title="Parameter combinations">
			{overloads.map((overload) => {
				const names = (overload.parameterName ?? []).join(", ");
				return (
					<div key={`${names}|${overload.comment ?? ""}`} className="py-3">
						{names ? (
							<code className="typo-code font-medium text-text-primary">
								{names}
							</code>
						) : (
							<span className="typo-body text-text-tertiary">
								No parameters
							</span>
						)}
						{overload.comment ? (
							<p className="mt-1 typo-body text-text-secondary">
								{overload.comment}
							</p>
						) : null}
					</div>
				);
			})}
		</ParamGroup>
	);
}

/**
 * What the request takes: the path parameters, the input parameters of the
 * FHIR OperationDefinition in the query (GET) or the body, and the
 * combinations they go in. The section isn't called Parameters: that's the
 * FHIR resource the body is.
 */
function RequestSection({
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
	const overloads = definition?.overload ?? [];
	const viaQuery = endpoint.route.method === "GET";
	return (
		<Section title="Request">
			{inPath ? (
				<ParamGroup title="Path parameters">
					<PathParameterRows variant={endpoint} />
				</ParamGroup>
			) : null}
			{!hasDefinition ? null : isLoading ? (
				<ParameterSkeleton />
			) : error ? (
				<DefinitionError error={error} />
			) : inputs.length > 0 ? (
				<ParamGroup
					title={viaQuery ? "Query parameters" : "Body"}
					note={
						viaQuery ? undefined : (
							<>
								a <ParametersResource /> resource
							</>
						)
					}
				>
					<DefinitionParameterRows parameters={inputs} />
				</ParamGroup>
			) : (
				<p className="typo-body text-text-tertiary">
					The operation takes no other parameters.
				</p>
			)}
			{overloads.length > 0 ? (
				<ParameterCombinations overloads={overloads} />
			) : null}
		</Section>
	);
}

/**
 * The output FHIR returns as the response body itself: a single `return`
 * parameter that is one resource. Other outputs, a `return` of a data type
 * such as Meta among them, come in a Parameters resource.
 */
function bareReturn(
	outputs: OperationParameter[],
	isResource: (type: string) => boolean,
): OperationParameter | undefined {
	const [only] = outputs;
	return outputs.length === 1 &&
		only?.name === "return" &&
		only.max === "1" &&
		isResource(only.type ?? "")
		? only
		: undefined;
}

/**
 * What the response gives: the resource the operation returns and what it
 * holds, or the output parameters in a Parameters resource.
 */
function ResponseSection({
	definition,
}: {
	definition: OperationDefinition | undefined;
}) {
	const resourceTypes = useResourceTypes().data;
	const outputs = (definition?.parameter ?? []).filter(
		(parameter) => parameter.use === "out",
	);
	if (outputs.length === 0) return null;
	const bare = bareReturn(
		outputs,
		(type) => type === "Resource" || (resourceTypes?.includes(type) ?? false),
	);
	return (
		<Section title="Response">
			{bare ? (
				<ParamGroup
					title="Body"
					note={<ResourceNote type={bare.type ?? "Resource"} />}
				>
					{bare.documentation ? (
						<Markdown
							text={bare.documentation}
							className="py-3 typo-body text-text-secondary"
						/>
					) : null}
				</ParamGroup>
			) : (
				<ParamGroup
					title="Body"
					note={
						<>
							a <ParametersResource /> resource
						</>
					}
				>
					<DefinitionParameterRows parameters={outputs} />
				</ParamGroup>
			)}
		</Section>
	);
}

/** A text of the definition under its name: Description, Purpose, Comment. */
function TextSection({ title, text }: { title: string; text: string }) {
	return (
		<Section title={title}>
			<Markdown text={text} className="typo-body text-text-primary" />
		</Section>
	);
}

/**
 * The definition with the parameters that apply at the level the endpoint
 * invokes the operation at: R5 scopes some, e.g. `$expand`'s `url` to the
 * type level.
 */
function atLevel(
	definition: OperationDefinition | undefined,
	level: OperationLevel | undefined,
): OperationDefinition | undefined {
	const parameters = definition?.parameter;
	if (
		!definition ||
		!level ||
		!parameters?.some((parameter) => parameter.scope)
	)
		return definition;
	return {
		...definition,
		parameter: parameters.filter(
			(parameter) => !parameter.scope || parameter.scope.includes(level),
		),
	};
}

/**
 * The documentation of one operation: its tags with the buttons to its
 * documentation, the request to try as its heading and its name, then the
 * OperationDefinition under headings: Description, Purpose, Request,
 * Response, Comment.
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
	const definition = atLevel(
		definitionQuery.data,
		operation.fhirOperation?.level,
	);
	// The route the page was opened with, e.g. an Organization-scoped one.
	const endpoint: ApiVariant = operation.endpoints.find(
		(item) => item.route.id === routeId,
	) ??
		operation.endpoints[0] ?? { kind: "aidbox", route: operation.primary };
	const request = useRequestTemplate(operation, endpoint, definition);
	const specUrl = operation.specUrl ?? specificationPage(selected);
	// The shown route's page, e.g. the Organization-scoped API's for its routes.
	const docsUrl = endpoint.route.docsUrl ?? operation.docsUrl;
	const lead =
		operation.summary ?? (selected ? definitionTitle(selected) : undefined);
	const chooser = matching.length > 1 ? selected : undefined;

	return (
		<MarkdownLinkBase.Provider value={linkBase(definition)}>
			<div className="h-full overflow-y-auto">
				<article className="mx-auto flex max-w-[990px] flex-col gap-12 px-8 pt-8 pb-24">
					<header className="flex flex-col gap-5">
						<div className="flex flex-col gap-3">
							<div
								className={cn(
									"flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2",
									TEXT_INSET_LEFT,
								)}
							>
								<Tags operation={operation} endpoint={endpoint} />
								<References
									docsUrl={docsUrl}
									specUrl={specUrl}
									definitionId={selected?.id}
								/>
							</div>
							<RequestLine request={request} />
						</div>
						{lead || chooser ? (
							<div className={cn("flex flex-col gap-3", TEXT_INSET)}>
								{lead ? (
									<p className="text-[15px] leading-6 text-text-primary">
										{lead}
									</p>
								) : null}
								{chooser ? (
									<div className="flex flex-wrap items-center gap-3">
										<span className="typo-body text-text-secondary">
											Defined for
										</span>
										<SegmentControl
											value={chooser.id}
											onValueChange={setChosenId}
											items={matching.map((item) => ({
												value: item.id,
												label: definitionLabel(item, matching),
											}))}
										/>
									</div>
								) : null}
							</div>
						) : null}
					</header>
					{selected && definitionQuery.isLoading ? (
						<Section title="Description">
							<div className="flex flex-col gap-2">
								<Skeleton className="h-4 w-full" />
								<Skeleton className="h-4 w-2/3" />
							</div>
						</Section>
					) : definition?.description ? (
						<TextSection title="Description" text={definition.description} />
					) : null}
					{definition?.purpose ? (
						<TextSection title="Purpose" text={definition.purpose} />
					) : null}
					<RequestSection
						endpoint={endpoint}
						hasDefinition={selected !== undefined}
						definition={definition}
						isLoading={definitionQuery.isLoading}
						error={definitionQuery.error}
					/>
					<ResponseSection definition={definition} />
					{definition?.comment ? (
						<TextSection title="Comment" text={definition.comment} />
					) : null}
				</article>
			</div>
		</MarkdownLinkBase.Provider>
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
