import type { OperationDefinition, OperationParameter } from "./api";
import {
	type ApiOperation,
	type ApiRoute,
	type HttpMethod,
	type PathSegment,
	paramLabel,
} from "./model";

/** Values typed for path parameters, by parameter name. */
export type ParamValues = Record<string, string>;

function encodeValue(value: string, wildcard: boolean): string {
	if (!wildcard) return encodeURIComponent(value);
	return value.split("/").map(encodeURIComponent).join("/");
}

/** The path with the typed values; a parameter left empty stays `{name}`. */
export function fillPath(segments: PathSegment[], values: ParamValues): string {
	return `/${segments
		.map((segment) => {
			if (segment.kind === "literal") return segment.value;
			const value = values[segment.name]?.trim();
			return value
				? encodeValue(value, segment.wildcard)
				: `{${paramLabel(segment.name)}}`;
		})
		.join("/")}`;
}

export function pathParams(route: ApiRoute) {
	return route.segments.flatMap((segment) =>
		segment.kind === "param" ? [segment] : [],
	);
}

function capitalize(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

const NUMBER_TYPES = new Set([
	"integer",
	"positiveInt",
	"unsignedInt",
	"decimal",
	"integer64",
]);

/** A Parameters.parameter entry with an empty value of the parameter's type. */
function parameterTemplate(
	parameter: OperationParameter,
	isResourceType: (type: string) => boolean,
): Record<string, unknown> {
	const type = parameter.type ?? "string";
	if (parameter.part && parameter.part.length > 0) {
		return {
			name: parameter.name,
			part: requiredInputs(parameter.part).map((part) =>
				parameterTemplate(part, isResourceType),
			),
		};
	}
	if (type === "Resource" || isResourceType(type)) {
		return {
			name: parameter.name,
			resource: { resourceType: type === "Resource" ? "" : type },
		};
	}
	if (type === "boolean") return { name: parameter.name, valueBoolean: false };
	if (NUMBER_TYPES.has(type))
		return { name: parameter.name, [`value${capitalize(type)}`]: 0 };
	if (/^[a-z]/.test(type))
		return { name: parameter.name, [`value${capitalize(type)}`]: "" };
	return { name: parameter.name, [`value${type}`]: {} };
}

function requiredInputs(
	parameters: OperationParameter[],
): OperationParameter[] {
	return parameters.filter(
		(parameter) => parameter.use !== "out" && parameter.min > 0,
	);
}

function json(value: unknown): string {
	return JSON.stringify(value, null, 2);
}

/**
 * A body to start from: the Parameters of a FHIR operation with its required
 * inputs, a resource for create and update, a Bundle for a transaction.
 */
export function bodyTemplate(
	operation: ApiOperation,
	method: HttpMethod,
	values: ParamValues,
	definition: OperationDefinition | undefined,
	isResourceType: (type: string) => boolean,
): string | undefined {
	if (method === "GET" || method === "DELETE") return undefined;
	const resourceType =
		values["resource/type"]?.trim() || values["resource-type"]?.trim() || "";
	if (definition && method === "POST") {
		return json({
			resourceType: "Parameters",
			parameter: requiredInputs(definition.parameter ?? []).map((parameter) =>
				parameterTemplate(parameter, isResourceType),
			),
		});
	}
	switch (operation.title) {
		case "Create":
			return json({ resourceType });
		case "Update":
			return json({ resourceType, id: values["resource/id"]?.trim() ?? "" });
		case "Transaction or batch":
			return json({ resourceType: "Bundle", type: "transaction", entry: [] });
		default:
			return undefined;
	}
}

/** The required inputs of a FHIR operation invoked with GET: query parameters. */
export function requiredQueryParams(
	method: HttpMethod,
	definition: OperationDefinition | undefined,
): string[] {
	if (method !== "GET" || !definition) return [];
	return requiredInputs(definition.parameter ?? []).map(
		(parameter) => parameter.name,
	);
}

/** The key of a query parameter's value, apart from the path parameters. */
export function queryKey(name: string): string {
	return `?${name}`;
}

/** The query string with the typed values: `?url=…&count=`. */
export function fillQuery(names: string[], values: ParamValues): string {
	if (names.length === 0) return "";
	const pairs = names.map(
		(name) =>
			`${encodeURIComponent(name)}=${encodeURIComponent(values[queryKey(name)]?.trim() ?? "")}`,
	);
	return `?${pairs.join("&")}`;
}
