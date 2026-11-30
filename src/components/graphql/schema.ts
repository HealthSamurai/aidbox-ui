import { useQuery } from "@tanstack/react-query";
import {
	buildClientSchema,
	type GraphQLNamedType,
	type GraphQLSchema,
	getIntrospectionQuery,
	getNamedType,
	type IntrospectionQuery,
	isEnumType,
	isInputObjectType,
	isInterfaceType,
	isObjectType,
	isScalarType,
	isUnionType,
	printType,
} from "graphql";
import { useAidboxClient } from "../../AidboxClient";
import { graphqlErrors, postGraphql } from "./request";

export const GRAPHQL_SCHEMA_QUERY_KEY = "graphql-schema";

/**
 * The Aidbox GraphQL schema, built from an introspection query.
 *
 * Each visit to the page fetches the schema again, so new packages and search
 * parameters show up without a reload button. The schema from the last visit
 * keeps serving completion and docs until the new one arrives: the
 * introspection response is about 12 MB with the default FHIR packages.
 */
export function useGraphqlSchema() {
	const client = useAidboxClient();
	return useQuery({
		queryKey: [GRAPHQL_SCHEMA_QUERY_KEY, client.getBaseUrl()],
		queryFn: async ({ signal }) => {
			const response = await postGraphql(
				client,
				{ query: getIntrospectionQuery() },
				signal,
			);
			const [error] = graphqlErrors(response.body);
			if (error) throw new Error(error.message);
			if (response.status < 200 || response.status >= 300) {
				throw new Error(
					`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`,
				);
			}
			const { data } = JSON.parse(response.body) as {
				data?: IntrospectionQuery;
			};
			if (!data) throw new Error("The introspection response has no data");
			return buildClientSchema(data);
		},
		staleTime: Number.POSITIVE_INFINITY,
		refetchOnMount: "always",
		refetchOnWindowFocus: false,
		retry: false,
	});
}

const resourceTypesCache = new WeakMap<GraphQLSchema, Set<string>>();

/**
 * Names of the types the root query returns directly. In Aidbox these are the
 * resource types (`Patient`, `PatientList: [Patient]`, ...).
 */
export function resourceTypeNames(schema: GraphQLSchema): Set<string> {
	const cached = resourceTypesCache.get(schema);
	if (cached) return cached;
	const names = new Set<string>();
	for (const field of Object.values(schema.getQueryType()?.getFields() ?? {})) {
		names.add(getNamedType(field.type).name);
	}
	resourceTypesCache.set(schema, names);
	return names;
}

/** The SDL keyword for the kind of a type: "type", "union", "enum", ... */
export function kindLabel(type: GraphQLNamedType) {
	if (isObjectType(type)) return "type";
	if (isUnionType(type)) return "union";
	if (isEnumType(type)) return "enum";
	if (isInputObjectType(type)) return "input";
	if (isInterfaceType(type)) return "interface";
	if (isScalarType(type)) return "scalar";
	return "";
}

/** Types and root query fields whose names contain `term`, case-insensitively. */
export function searchSchema(
	schema: GraphQLSchema,
	term: string,
	limit: number,
) {
	const query = term.trim().toLowerCase();
	const types = Object.values(schema.getTypeMap())
		.filter(
			(type) =>
				!type.name.startsWith("__") && type.name.toLowerCase().includes(query),
		)
		.sort((a, b) => a.name.length - b.name.length)
		.slice(0, limit)
		.map((type) => ({ name: type.name, kind: kindLabel(type) }));
	const rootFields = Object.values(schema.getQueryType()?.getFields() ?? {})
		.filter((field) => field.name.toLowerCase().includes(query))
		.slice(0, limit)
		.map((field) => ({ name: field.name, type: String(field.type) }));
	return { types, rootFields };
}

/**
 * A type, or one of its fields with its arguments, in GraphQL SDL. Fields of a
 * type are listed without arguments: the query type alone has hundreds of
 * fields, most with dozens of search parameters.
 */
export function describeSchemaItem(
	schema: GraphQLSchema,
	typeName: string,
	fieldName?: string,
): string | null {
	const type = schema.getType(typeName);
	if (!type) return null;
	const hasFields =
		isObjectType(type) || isInterfaceType(type) || isInputObjectType(type);
	if (fieldName) {
		const field = hasFields ? type.getFields()[fieldName] : undefined;
		if (!field) return null;
		const args =
			"args" in field && field.args.length > 0
				? `(\n${field.args.map((arg) => `  ${arg.name}: ${arg.type}`).join("\n")}\n)`
				: "";
		return `${type.name}.${field.name}${args}: ${field.type}`;
	}
	if (hasFields) {
		const fields = Object.values(type.getFields()).map((field) => {
			const args =
				"args" in field && field.args.length > 0
					? `(${field.args.length} arguments)`
					: "";
			return `  ${field.name}${args}: ${field.type}`;
		});
		return `${kindLabel(type)} ${type.name} {\n${fields.join("\n")}\n}`;
	}
	return printType(type);
}
