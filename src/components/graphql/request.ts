import type { AidboxClientR5 } from "../../AidboxClient";
import type { Header } from "../rest/active-tabs";

export type GraphqlRequest = {
	query: string;
	variables?: Record<string, unknown>;
	operationName?: string;
};

export type GraphqlResponse = {
	status: number;
	statusText: string;
	/** Lowercase names, as the REST console shows them. */
	headers: Record<string, string>;
	body: string;
	duration: number;
};

export type GraphqlError = {
	message: string;
	locations?: { line: number; column: number }[];
	path?: (string | number)[];
	extensions?: Record<string, unknown>;
};

const JSON_HEADERS = {
	"Content-Type": "application/json",
	Accept: "application/json",
};

/**
 * The headers to send: the JSON content type and accept, then the checked rows
 * of the headers form that have a name and a value, as REST headers are. A row
 * replaces a header of the same name in any letter case.
 */
export function requestHeaders(rows: Header[] = []): Record<string, string> {
	const headers = new Map<string, [string, string]>(
		Object.entries(JSON_HEADERS).map(([name, value]) => [
			name.toLowerCase(),
			[name, value],
		]),
	);
	for (const { name, value, enabled } of rows) {
		const key = name.trim();
		if (!key || !value || enabled === false) continue;
		headers.set(key.toLowerCase(), [key, value]);
	}
	return Object.fromEntries(headers.values());
}

/**
 * POST a GraphQL request to Aidbox's `/$graphql`.
 *
 * Goes through the auth provider's fetch rather than `client.rawRequest` so the
 * request can be aborted. Aidbox reports GraphQL errors with HTTP 200 in the
 * `errors` array, so a non-2xx status means the request itself failed.
 */
export async function postGraphql(
	client: AidboxClientR5,
	request: GraphqlRequest,
	signal?: AbortSignal,
	headers = requestHeaders(),
): Promise<GraphqlResponse> {
	const start = performance.now();
	const response = await client.authProvider.fetch(
		`${client.getBaseUrl()}/$graphql`,
		{
			method: "POST",
			headers,
			body: JSON.stringify(request),
			...(signal && { signal }),
		},
	);
	const body = await response.text();
	return {
		status: response.status,
		statusText: response.statusText,
		headers: Object.fromEntries(response.headers.entries()),
		body,
		duration: performance.now() - start,
	};
}

/** The `errors` array of a GraphQL response body, if the body has one. */
export function graphqlErrors(body: string): GraphqlError[] {
	try {
		const parsed: unknown = JSON.parse(body);
		if (
			parsed &&
			typeof parsed === "object" &&
			"errors" in parsed &&
			Array.isArray(parsed.errors)
		) {
			return parsed.errors.filter(
				(error: unknown): error is GraphqlError =>
					!!error &&
					typeof error === "object" &&
					"message" in error &&
					typeof error.message === "string",
			);
		}
	} catch {
		// Not JSON: there are no GraphQL errors to point at.
	}
	return [];
}

/**
 * Parse the variables editor content. Empty content means no variables.
 * Throws an Error with a user-facing message when the content is not a JSON object.
 */
export function parseVariables(
	text: string,
): Record<string, unknown> | undefined {
	if (!text.trim()) return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		throw new Error(
			`Variables are not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new Error("Variables must be a JSON object");
	}
	return parsed as Record<string, unknown>;
}
