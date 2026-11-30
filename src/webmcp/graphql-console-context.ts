export type GraphqlRunResult =
	| {
			status: number;
			statusText: string;
			duration: number;
			errors: number;
			body: string;
	  }
	| { error: string };

export interface GraphqlConsoleActions {
	getQuery: () => string;
	setQuery: (query: string) => void;
	/** The variables to send as JSON text, "" when none are set. */
	getVariables: () => string;
	/** Replace the variables form with a JSON object's entries. Throws on invalid JSON. */
	setVariables: (variables: string) => void;
	prettify: () => void;
	/**
	 * Run the operation under the cursor, or `operationName` when given, with
	 * the form's variables or `variables` (JSON text) when given.
	 */
	run: (
		operationName?: string,
		variables?: string,
	) => Promise<GraphqlRunResult>;
	getResponse: () => GraphqlRunResult | null;
	getSchemaStatus: () => {
		status: "loading" | "ready" | "error";
		error?: string;
		types?: number;
	};
	reloadSchema: () => Promise<void>;
	/** Type and root field names that contain `term`, case-insensitively. */
	searchSchema: (
		term: string,
		limit: number,
	) => {
		types: { name: string; kind: string }[];
		rootFields: { name: string; type: string }[];
	} | null;
	/** The type, or one of its fields with arguments, in GraphQL SDL. */
	describe: (type: string, field?: string) => string | null;
	openDocs: (type: string, field?: string) => void;
	getHistory: (
		search: string | undefined,
		limit: number,
	) => { id: string; query: string; variables: string; timestamp: string }[];
	/** Select the tab with the entry's text, or open one. */
	openHistoryEntry: (id: string) => boolean;
	/** Open tabs in order, with the title each one shows. */
	listTabs: () => { id: string; title: string; selected: boolean }[];
	selectTab: (id: string) => boolean;
	/** Open a tab, optionally with a query and variables, and select it. */
	addTab: (query?: string, variables?: string) => string;
	/** Close a tab, the selected one by default. */
	closeTab: (id?: string) => boolean;
}
