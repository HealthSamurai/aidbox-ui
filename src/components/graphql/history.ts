import { useCallback } from "react";
import { useLocalStorage } from "../../hooks";
import { generateId } from "../../utils";

export type GraphqlHistoryEntry = {
	id: string;
	query: string;
	variables: string;
	timestamp: string;
};

export const GRAPHQL_HISTORY_KEY = "graphql-console-history";

const MAX_ENTRIES = 100;

/**
 * Queries run in the GraphQL console, newest first, in localStorage.
 *
 * Aidbox's `ui_history` resource keeps the REST and SQL console history, but its
 * `type` only allows "http" and "sql".
 */
export function useGraphqlHistory() {
	const [entries, setEntries] = useLocalStorage<GraphqlHistoryEntry[]>({
		key: GRAPHQL_HISTORY_KEY,
		defaultValue: [],
		getInitialValueInEffect: false,
	});

	const add = useCallback(
		(query: string, variables: string) => {
			const entry: GraphqlHistoryEntry = {
				id: generateId(),
				query: query.trim(),
				variables: variables.trim(),
				timestamp: new Date().toISOString(),
			};
			if (!entry.query) return;
			// Running a query again moves it to the top instead of adding a copy.
			setEntries((previous) =>
				[
					entry,
					...previous.filter(
						(item) =>
							item.query !== entry.query || item.variables !== entry.variables,
					),
				].slice(0, MAX_ENTRIES),
			);
		},
		[setEntries],
	);

	const remove = useCallback(
		(id: string) =>
			setEntries((previous) => previous.filter((item) => item.id !== id)),
		[setEntries],
	);

	const clear = useCallback(() => setEntries([]), [setEntries]);

	return { entries, add, remove, clear };
}
