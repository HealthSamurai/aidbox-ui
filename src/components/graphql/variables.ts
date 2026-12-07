import { generateId } from "../../utils";
import type { Header } from "../rest/active-tabs";
import { parseVariables } from "./request";

/** A row of the variables form, which is the REST console's headers editor. */
export type GraphqlVariable = Header;

export function emptyVariable(): GraphqlVariable {
	return { id: generateId(), name: "", value: "", enabled: true };
}

/** The rows with an empty one to type the next variable into, as in REST headers. */
export function withEmptyRow(rows: GraphqlVariable[]): GraphqlVariable[] {
	return rows.some((row) => !row.name && !row.value)
		? rows
		: [...rows, emptyVariable()];
}

/**
 * The variables to send, undefined when none are set. Unchecked rows and rows
 * without a name or a value are skipped, as REST headers are. Values go as
 * typed: Aidbox's arguments are strings, lists of strings and integers, and it
 * reads "5" as 5. A repeated name makes a list, for the `*_list` arguments.
 */
export function variablesObject(
	rows: GraphqlVariable[],
): Record<string, string | string[]> | undefined {
	const values = new Map<string, string[]>();
	for (const { name, value, enabled } of rows) {
		const key = name.trim();
		if (!key || !value || enabled === false) continue;
		values.set(key, [...(values.get(key) ?? []), value]);
	}
	if (values.size === 0) return undefined;
	return Object.fromEntries(
		[...values].map(([name, list]): [string, string | string[]] => [
			name,
			list.length > 1 ? list : (list[0] ?? ""),
		]),
	);
}

/** The variables to send as JSON text, "" when none are set. History keeps it. */
export function variablesJson(rows: GraphqlVariable[]): string {
	const variables = variablesObject(rows);
	return variables ? JSON.stringify(variables) : "";
}

/**
 * Rows for variables given as JSON text, from history or WebMCP. A list makes
 * a row per item. Throws when the text is not a JSON object.
 */
export function variableRows(text: string): GraphqlVariable[] {
	const rows = Object.entries(parseVariables(text) ?? {}).flatMap(
		([name, value]) =>
			(Array.isArray(value) ? value : [value])
				.filter((item) => item !== null && item !== undefined)
				.map((item) => ({
					id: generateId(),
					name,
					value: typeof item === "string" ? item : JSON.stringify(item),
					enabled: true,
				})),
	);
	return withEmptyRow(rows);
}

// `$name:` only appears in variable definitions; uses are `$name` alone.
const DEFINITION = /\$([_A-Za-z][_0-9A-Za-z]*)\s*:/g;

/** Variable names defined in the query, offered in the name field. */
export function definedVariables(query: string): string[] {
	const names = new Set<string>();
	for (const [, name] of query.matchAll(DEFINITION)) {
		if (name) names.add(name);
	}
	return [...names];
}
