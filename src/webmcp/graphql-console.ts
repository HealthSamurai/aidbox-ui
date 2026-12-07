import type { RefObject } from "react";
import { useEffect } from "react";
import type { GraphqlConsoleActions } from "./graphql-console-context";

function textResult(text: string) {
	return { content: [{ type: "text" as const, text }] };
}

function jsonResult(value: unknown) {
	return textResult(JSON.stringify(value, null, 2));
}

function variablesText(value: unknown): string {
	if (value === undefined || value === null) return "";
	return typeof value === "string" ? value : JSON.stringify(value);
}

function errorResult(error: unknown) {
	return jsonResult({
		error: error instanceof Error ? error.message : String(error),
	});
}

const VARIABLES_DESCRIPTION =
	"Variables as a JSON object or a JSON string. Values are sent as strings; " +
	"an array sends a list, for the *_list arguments.";

const TOOL_NAMES = [
	"execute_graphql",
	"run_graphql",
	"get_graphql_query",
	"set_graphql_query",
	"get_graphql_variables",
	"set_graphql_variables",
	"prettify_graphql",
	"get_graphql_response",
	"get_graphql_schema_status",
	"reload_graphql_schema",
	"search_graphql_schema",
	"describe_graphql_type",
	"open_graphql_docs",
	"get_graphql_history",
	"open_graphql_history_entry",
	"list_graphql_tabs",
	"select_graphql_tab",
	"add_graphql_tab",
	"close_graphql_tab",
] as const;

export function useWebMCPGraphqlConsole(
	actionsRef: RefObject<GraphqlConsoleActions>,
) {
	useEffect(() => {
		if (!navigator.modelContext) return;

		navigator.modelContext.registerTool({
			name: "execute_graphql",
			description:
				"[GraphQL] Put a query (and optionally variables) into the selected tab and run it " +
				"against Aidbox's /$graphql. Returns HTTP status, duration, the number of GraphQL " +
				"errors, and the response body. Aidbox reports GraphQL errors with HTTP 200 " +
				"in the body's `errors` array.",
			inputSchema: {
				type: "object",
				properties: {
					query: { type: "string", description: "GraphQL document" },
					variables: {
						type: ["object", "string"],
						description: VARIABLES_DESCRIPTION,
					},
					operationName: {
						type: "string",
						description:
							"Operation to run when the document has several. Defaults to the first one.",
					},
				},
				required: ["query"],
			},
			execute: async (args: Record<string, unknown>) => {
				const actions = actionsRef.current;
				const variables = variablesText(args.variables);
				try {
					actions.setVariables(variables);
				} catch (error) {
					return errorResult(error);
				}
				actions.setQuery(String(args.query ?? ""));
				const operationName =
					typeof args.operationName === "string"
						? args.operationName
						: undefined;
				// The form shows the variables after a render; run with them now.
				return jsonResult(await actions.run(operationName, variables));
			},
		});

		navigator.modelContext.registerTool({
			name: "run_graphql",
			description:
				"[GraphQL] Run the query in the editor as is. Runs the operation under " +
				"the cursor, or `operationName` when given.",
			inputSchema: {
				type: "object",
				properties: {
					operationName: {
						type: "string",
						description: "Operation to run when the document has several",
					},
				},
			},
			execute: async (args: Record<string, unknown>) => {
				const operationName =
					typeof args.operationName === "string"
						? args.operationName
						: undefined;
				return jsonResult(await actionsRef.current.run(operationName));
			},
		});

		navigator.modelContext.registerTool({
			name: "get_graphql_query",
			description: "[GraphQL] Get the query editor content.",
			inputSchema: { type: "object", properties: {} },
			execute: async () => textResult(actionsRef.current.getQuery()),
		});

		navigator.modelContext.registerTool({
			name: "set_graphql_query",
			description:
				"[GraphQL] Replace the query editor content without running it.",
			inputSchema: {
				type: "object",
				properties: {
					query: { type: "string", description: "GraphQL document" },
				},
				required: ["query"],
			},
			execute: async (args: { query: string }) => {
				actionsRef.current.setQuery(args.query);
				return textResult("Query set");
			},
		});

		navigator.modelContext.registerTool({
			name: "get_graphql_variables",
			description:
				'[GraphQL] Get the variables to send as a JSON object ("" when none are set).',
			inputSchema: { type: "object", properties: {} },
			execute: async () => textResult(actionsRef.current.getVariables()),
		});

		navigator.modelContext.registerTool({
			name: "set_graphql_variables",
			description:
				"[GraphQL] Replace the variables form with an object's entries. Pass an empty string to clear it.",
			inputSchema: {
				type: "object",
				properties: {
					variables: {
						type: ["object", "string"],
						description: VARIABLES_DESCRIPTION,
					},
				},
				required: ["variables"],
			},
			execute: async (args: Record<string, unknown>) => {
				try {
					actionsRef.current.setVariables(variablesText(args.variables));
				} catch (error) {
					return errorResult(error);
				}
				return textResult("Variables set");
			},
		});

		navigator.modelContext.registerTool({
			name: "prettify_graphql",
			description:
				"[GraphQL] Format the query. A query with comments is left as is.",
			inputSchema: { type: "object", properties: {} },
			execute: async () => {
				actionsRef.current.prettify();
				return textResult(actionsRef.current.getQuery());
			},
		});

		navigator.modelContext.registerTool({
			name: "get_graphql_response",
			description:
				"[GraphQL] Get the last response: status, duration, GraphQL error count and body.",
			inputSchema: { type: "object", properties: {} },
			execute: async () => {
				const response = actionsRef.current.getResponse();
				return response ? jsonResult(response) : textResult("No response yet");
			},
		});

		navigator.modelContext.registerTool({
			name: "get_graphql_schema_status",
			description:
				"[GraphQL] Whether the schema (used for autocompletion, validation and docs) " +
				"is loading, ready, or failed to load.",
			inputSchema: { type: "object", properties: {} },
			execute: async () => jsonResult(actionsRef.current.getSchemaStatus()),
		});

		navigator.modelContext.registerTool({
			name: "reload_graphql_schema",
			description:
				"[GraphQL] Fetch the schema again, e.g. after loading FHIR packages or " +
				"changing search parameters.",
			inputSchema: { type: "object", properties: {} },
			execute: async () => {
				await actionsRef.current.reloadSchema();
				return jsonResult(actionsRef.current.getSchemaStatus());
			},
		});

		navigator.modelContext.registerTool({
			name: "search_graphql_schema",
			description:
				"[GraphQL] Find types and root query fields by name. Root fields are " +
				"`<Resource>` (read by id), `<Resource>List` (search) and `<Resource>History`.",
			inputSchema: {
				type: "object",
				properties: {
					term: {
						type: "string",
						description: "Case-insensitive substring of the name",
					},
					limit: {
						type: "number",
						description: "Maximum results per group (default 50)",
					},
				},
				required: ["term"],
			},
			execute: async (args: Record<string, unknown>) => {
				const limit = typeof args.limit === "number" ? args.limit : 50;
				const result = actionsRef.current.searchSchema(
					String(args.term ?? ""),
					limit,
				);
				return result ? jsonResult(result) : textResult("Schema not loaded");
			},
		});

		navigator.modelContext.registerTool({
			name: "describe_graphql_type",
			description:
				"[GraphQL] Describe a type in GraphQL SDL, or one of its fields with all " +
				"arguments. A type lists its fields with argument counts only.",
			inputSchema: {
				type: "object",
				properties: {
					type: { type: "string", description: "Type name, e.g. QueryType" },
					field: {
						type: "string",
						description: "Field name, e.g. PatientList",
					},
				},
				required: ["type"],
			},
			execute: async (args: Record<string, unknown>) => {
				const field = typeof args.field === "string" ? args.field : undefined;
				const description = actionsRef.current.describe(
					String(args.type ?? ""),
					field,
				);
				return textResult(
					description ?? "Not found in the schema, or the schema is not loaded",
				);
			},
		});

		navigator.modelContext.registerTool({
			name: "open_graphql_docs",
			description:
				"[GraphQL] Open a type, or a field of a type, in the Docs panel.",
			inputSchema: {
				type: "object",
				properties: {
					type: { type: "string", description: "Type name" },
					field: { type: "string", description: "Field name" },
				},
				required: ["type"],
			},
			execute: async (args: Record<string, unknown>) => {
				const field = typeof args.field === "string" ? args.field : undefined;
				actionsRef.current.openDocs(String(args.type ?? ""), field);
				return textResult("Docs opened");
			},
		});

		navigator.modelContext.registerTool({
			name: "get_graphql_history",
			description: "[GraphQL] Queries run in this browser, newest first.",
			inputSchema: {
				type: "object",
				properties: {
					search: {
						type: "string",
						description: "Filter by a substring of the query or variables",
					},
					limit: {
						type: "number",
						description: "Maximum entries (default 20)",
					},
				},
			},
			execute: async (args: Record<string, unknown>) => {
				const search =
					typeof args.search === "string" ? args.search : undefined;
				const limit = typeof args.limit === "number" ? args.limit : 20;
				return jsonResult(actionsRef.current.getHistory(search, limit));
			},
		});

		navigator.modelContext.registerTool({
			name: "open_graphql_history_entry",
			description:
				"[GraphQL] Open a history entry by its id (see get_graphql_history): selects the tab " +
				"with the same query and variables, or opens a new one.",
			inputSchema: {
				type: "object",
				properties: { id: { type: "string", description: "Entry id" } },
				required: ["id"],
			},
			execute: async (args: { id: string }) =>
				textResult(
					actionsRef.current.openHistoryEntry(args.id)
						? "History entry opened"
						: `No history entry with id ${args.id}`,
				),
		});

		navigator.modelContext.registerTool({
			name: "list_graphql_tabs",
			description:
				"[GraphQL] List the query tabs in order: id, title (operation name or first " +
				"root field) and whether the tab is selected. The query tools work on the selected tab.",
			inputSchema: { type: "object", properties: {} },
			execute: async () => jsonResult(actionsRef.current.listTabs()),
		});

		navigator.modelContext.registerTool({
			name: "select_graphql_tab",
			description: "[GraphQL] Select a query tab by its id.",
			inputSchema: {
				type: "object",
				properties: { id: { type: "string", description: "Tab id" } },
				required: ["id"],
			},
			execute: async (args: { id: string }) =>
				textResult(
					actionsRef.current.selectTab(args.id)
						? `Selected tab ${args.id}`
						: `No tab with id ${args.id}`,
				),
		});

		navigator.modelContext.registerTool({
			name: "add_graphql_tab",
			description:
				"[GraphQL] Open a new query tab, optionally with a query and variables, and select it.",
			inputSchema: {
				type: "object",
				properties: {
					query: { type: "string", description: "GraphQL document" },
					variables: {
						type: ["object", "string"],
						description: VARIABLES_DESCRIPTION,
					},
				},
			},
			execute: async (args: Record<string, unknown>) => {
				let id: string;
				try {
					id = actionsRef.current.addTab(
						typeof args.query === "string" ? args.query : "",
						variablesText(args.variables),
					);
				} catch (error) {
					return errorResult(error);
				}
				return textResult(`Opened tab ${id}`);
			},
		});

		navigator.modelContext.registerTool({
			name: "close_graphql_tab",
			description:
				"[GraphQL] Close a query tab, the selected one when id is omitted. " +
				"Closing the last tab leaves an empty one.",
			inputSchema: {
				type: "object",
				properties: { id: { type: "string", description: "Tab id" } },
			},
			execute: async (args: Record<string, unknown>) => {
				const id = typeof args.id === "string" ? args.id : undefined;
				return textResult(
					actionsRef.current.closeTab(id)
						? `Closed tab ${id ?? "(selected)"}`
						: `No tab with id ${id}`,
				);
			},
		});

		return () => {
			for (const name of TOOL_NAMES) {
				navigator.modelContext?.unregisterTool(name);
			}
		};
	}, [actionsRef]);
}
