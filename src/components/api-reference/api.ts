import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useAidboxClient } from "../../AidboxClient";
import { useRoutes } from "../rest/url-autocomplete";
import {
	type ApiOperation,
	type ApiReference,
	buildReference,
	collectRoutes,
	type FhirOperationRef,
} from "./model";

/**
 * The operations of Aidbox's routing table. It shares the REST console's
 * `$routes` query, which is loaded once per session; `refetch` retries it
 * after an error.
 */
export function useApiReference(): {
	reference: ApiReference | undefined;
	isLoading: boolean;
	error: Error | null;
	refetch: () => void;
} {
	const routes = useRoutes();
	const reference = useMemo(
		() =>
			routes.data ? buildReference(collectRoutes(routes.data)) : undefined,
		[routes.data],
	);
	return {
		reference,
		isLoading: routes.isLoading,
		error: routes.error,
		refetch: () => {
			void routes.refetch();
		},
	};
}

export interface OperationDefinitionSummary {
	id: string;
	url?: string;
	version?: string;
	code: string;
	name?: string;
	title?: string;
	resource: string[];
	system: boolean;
	type: boolean;
	instance: boolean;
	affectsState?: boolean;
}

export interface Extension {
	url: string;
	valueCode?: string;
	valueInteger?: number;
	valueUri?: string;
	valueCanonical?: string;
}

export type OperationLevel = "system" | "type" | "instance";

export interface OperationParameter {
	name: string;
	use: "in" | "out";
	min: number;
	max: string;
	documentation?: string;
	type?: string;
	/** R5: the types an abstract `type` such as Element stands for. */
	allowedType?: string[];
	/** R5: the levels the parameter applies at; all of them when absent. */
	scope?: OperationLevel[];
	searchType?: string;
	targetProfile?: string[];
	binding?: { strength?: string; valueSet?: string };
	part?: OperationParameter[];
	extension?: Extension[];
}

export interface OperationDefinition extends OperationDefinitionSummary {
	description?: string;
	purpose?: string;
	comment?: string;
	parameter?: OperationParameter[];
	overload?: { parameterName?: string[]; comment?: string }[];
}

/** The values of an extension, e.g. the allowed types of a parameter. */
export function extensionValues(
	element: { extension?: Extension[] },
	url: string,
): (string | number)[] {
	return (element.extension ?? []).flatMap((extension) => {
		if (extension.url !== url) return [];
		const value =
			extension.valueCode ??
			extension.valueInteger ??
			extension.valueUri ??
			extension.valueCanonical;
		return value === undefined ? [] : [value];
	});
}

function toSummary(resource: unknown): OperationDefinitionSummary | undefined {
	if (typeof resource !== "object" || resource === null) return undefined;
	const value = resource as Record<string, unknown>;
	if (typeof value.id !== "string" || typeof value.code !== "string")
		return undefined;
	const text = (key: string) =>
		typeof value[key] === "string" ? (value[key] as string) : undefined;
	return {
		id: value.id,
		url: text("url"),
		version: text("version"),
		code: value.code.replace(/^\$/, ""),
		name: text("name"),
		title: text("title"),
		resource: Array.isArray(value.resource)
			? value.resource.filter(
					(type): type is string => typeof type === "string",
				)
			: [],
		system: value.system === true,
		type: value.type === true,
		instance: value.instance === true,
		...(typeof value.affectsState === "boolean"
			? { affectsState: value.affectsState }
			: {}),
	};
}

/**
 * The human name of a definition. FHIR R4 core definitions keep it in `name`
 * ("Value Set Expansion"); IGs put it in `title` and a computer name such as
 * "USCoreFetchDocumentReference" in `name`, which gets spaces.
 */
export function definitionTitle(definition: {
	title?: string;
	name?: string;
}): string | undefined {
	if (definition.title) return definition.title;
	const name = definition.name?.trim();
	if (!name) return undefined;
	if (/\s/.test(name)) return name;
	return name
		.replace(/[_-]+/g, " ")
		.replace(/([a-z\d])([A-Z])/g, "$1 $2")
		.replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
}

/**
 * The title the definitions agree on. Patient and Encounter `$everything`,
 * both candidates for a path that takes any type, have none.
 */
export function commonTitle(
	definitions: OperationDefinitionSummary[],
): string | undefined {
	const titles = new Set(
		definitions.flatMap((definition) => definitionTitle(definition) ?? []),
	);
	return titles.size === 1 ? [...titles][0] : undefined;
}

const HL7_DEFINITION = "http://hl7.org/fhir/OperationDefinition/";

/** HL7's own definitions first; one definition per canonical URL. */
function uniqueDefinitions(
	definitions: OperationDefinitionSummary[],
): OperationDefinitionSummary[] {
	const seen = new Set<string>();
	return [...definitions]
		.sort(
			(a, b) =>
				Number(!a.url?.startsWith(HL7_DEFINITION)) -
				Number(!b.url?.startsWith(HL7_DEFINITION)),
		)
		.filter((definition) => {
			const key = definition.url ?? definition.id;
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});
}

/** Summaries of the OperationDefinitions installed with FHIR packages. */
export function useOperationDefinitions() {
	const client = useAidboxClient();
	return useQuery({
		queryKey: ["api-reference", "operation-definitions"],
		staleTime: 5 * 60_000,
		refetchOnWindowFocus: false,
		queryFn: async () => {
			const result = await client.rawRequest({
				method: "GET",
				url: "/fhir/OperationDefinition?_count=5000&_elements=id,url,version,code,name,title,resource,system,type,instance,affectsState",
				headers: { Accept: "application/fhir+json" },
			});
			const bundle = (await result.response.json()) as {
				entry?: { resource?: unknown }[];
			};
			return uniqueDefinitions(
				(bundle.entry ?? []).flatMap(
					(entry) => toSummary(entry.resource) ?? [],
				),
			);
		},
	});
}

export function useOperationDefinition(id: string | undefined) {
	const client = useAidboxClient();
	return useQuery({
		queryKey: ["api-reference", "operation-definition", id],
		enabled: id !== undefined,
		staleTime: 5 * 60_000,
		refetchOnWindowFocus: false,
		queryFn: async () => {
			const result = await client.rawRequest({
				method: "GET",
				url: `/fhir/OperationDefinition/${encodeURIComponent(id ?? "")}`,
				headers: { Accept: "application/fhir+json" },
			});
			const resource = (await result.response.json()) as OperationDefinition;
			return {
				...resource,
				code: resource.code.replace(/^\$/, ""),
			} satisfies OperationDefinition;
		},
	});
}

function isGeneric(definition: OperationDefinitionSummary): boolean {
	return definition.resource.some(
		(type) => type === "Resource" || type === "DomainResource",
	);
}

/**
 * The OperationDefinitions of a FHIR operation: the same code, invoked at the
 * same level, for its resource type. A path that takes any type gets the
 * generic definitions, or the definitions of an operation defined for several
 * types (Patient and Encounter `$everything`). A single type's definition is
 * likely a namesake: Aidbox's `$lookup` on any type isn't CodeSystem
 * `$lookup`.
 */
export function matchDefinitions(
	operation: FhirOperationRef,
	definitions: OperationDefinitionSummary[],
): OperationDefinitionSummary[] {
	const candidates = definitions.filter(
		(definition) =>
			definition.code === operation.code && definition[operation.level],
	);
	if (operation.level === "system") return candidates;
	const { resourceType } = operation;
	if (resourceType) {
		const exact = candidates.filter((definition) =>
			definition.resource.includes(resourceType),
		);
		return exact.length > 0 ? exact : candidates.filter(isGeneric);
	}
	const generic = candidates.filter(isGeneric);
	if (generic.length > 0) return generic;
	const types = new Set(
		candidates.flatMap((definition) => definition.resource),
	);
	return types.size > 1 ? candidates : [];
}

/**
 * The title of an operation's FHIR OperationDefinitions, per operation;
 * resolved on demand and kept for the definitions it was made with.
 */
export function fhirTitleResolver(definitions: OperationDefinitionSummary[]) {
	const titles = new Map<string, string | undefined>();
	return (operation: ApiOperation): string | undefined => {
		const ref = operation.fhirOperation;
		if (!ref) return undefined;
		if (titles.has(operation.key)) return titles.get(operation.key);
		const title = commonTitle(matchDefinitions(ref, definitions));
		titles.set(operation.key, title);
		return title;
	};
}
