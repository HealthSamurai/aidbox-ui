import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuSeparator,
	ContextMenuTrigger,
	Tabs,
	TabsAddButton,
	TabsBrowserList,
	TabsListDropdown,
	TabsTrigger,
} from "@health-samurai/react-components";
import type { MouseEvent } from "react";
import { generateId } from "../../utils";
import type { Header } from "../rest/active-tabs";
import {
	emptyVariable,
	type GraphqlVariable,
	variableRows,
	withEmptyRow,
} from "./variables";

/** The request's tabs, like the REST console's Params, Headers and Body. */
export const REQUEST_TABS = ["query", "variables", "headers"] as const;
export type RequestTab = (typeof REQUEST_TABS)[number];

/** The response's tabs, as in the REST console. */
export const RESPONSE_TABS = ["body", "headers", "raw"] as const;
export type ResponseTab = (typeof RESPONSE_TABS)[number];

export interface GraphqlTab {
	id: string;
	query: string;
	/** Rows of the variables form, with an empty one at the end. */
	variables: GraphqlVariable[];
	/** Rows of the headers form, with an empty one at the end. */
	headers: Header[];
	selected?: boolean;
	/** The request tab shown; unset means the query. */
	requestTab?: RequestTab;
	/** The response tab shown; unset means the body. */
	responseTab?: ResponseTab;
}

export type SetGraphqlTabs = (
	value: GraphqlTab[] | ((previous: GraphqlTab[]) => GraphqlTab[]),
) => void;

export const DEFAULT_QUERY = `query {
  PatientList(_count: 5) {
    id
    name {
      family
      given
    }
    observations_as_subject {
      id
      code {
        coding {
          code
        }
      }
    }
  }
}
`;

export const DEFAULT_GRAPHQL_TAB: GraphqlTab = {
	id: "graphql-tab-default",
	query: DEFAULT_QUERY,
	variables: [
		{ id: "graphql-variable-default", name: "", value: "", enabled: true },
	],
	headers: [
		{ id: "graphql-header-default", name: "", value: "", enabled: true },
	],
	selected: true,
};

function storedVariables(variables: unknown): GraphqlVariable[] {
	if (Array.isArray(variables)) return withEmptyRow(variables);
	if (typeof variables === "string") {
		try {
			return variableRows(variables);
		} catch {
			// Invalid JSON from the old editor: start over.
		}
	}
	return [emptyVariable()];
}

/**
 * Tabs from localStorage. Builds before the variables form kept variables as
 * JSON text; those become rows. Builds before the request tabs had no headers
 * and kept whether the variables panel was open.
 */
export function deserializeTabs(value: string | undefined): GraphqlTab[] {
	let stored: unknown;
	try {
		stored = value ? JSON.parse(value) : undefined;
	} catch {
		stored = undefined;
	}
	if (!Array.isArray(stored) || stored.length === 0) {
		return [DEFAULT_GRAPHQL_TAB];
	}
	return stored.map(
		({
			variablesOpen: _,
			...tab
		}: Partial<GraphqlTab> & { id: string; variablesOpen?: boolean }) => ({
			...tab,
			query: tab.query ?? "",
			variables: storedVariables(tab.variables),
			headers: withEmptyRow(Array.isArray(tab.headers) ? tab.headers : []),
			requestTab: REQUEST_TABS.find((name) => name === tab.requestTab),
			responseTab: RESPONSE_TABS.find((name) => name === tab.responseTab),
		}),
	);
}

const TITLE_LENGTH = 30;

/** The operation name, else the first root field, else the start of the text. */
export function tabTitle(query: string) {
	const operation =
		/^\s*(?:query|mutation|subscription)\s+([_A-Za-z][_0-9A-Za-z]*)/m.exec(
			query,
		);
	if (operation?.[1]) return operation[1];
	const field = /\{\s*([_A-Za-z][_0-9A-Za-z]*)/.exec(query);
	if (field?.[1]) return field[1];
	const text = query.trim().replace(/\s+/g, " ");
	if (!text) return "New query";
	return text.length > TITLE_LENGTH ? `${text.slice(0, TITLE_LENGTH)}…` : text;
}

/** The tabs with a new one appended and selected. */
export function openTab(
	tabs: GraphqlTab[],
	query = "",
	variables: GraphqlVariable[] = [],
	headers: Header[] = [],
): { tabs: GraphqlTab[]; tab: GraphqlTab } {
	// Fresh row ids: the forms' value fields are keyed by them.
	const copy = (rows: Header[]) =>
		withEmptyRow(rows.map((row) => ({ ...row, id: generateId() })));
	const tab: GraphqlTab = {
		id: generateId(),
		query,
		variables: copy(variables),
		headers: copy(headers),
		selected: true,
	};
	return {
		tabs: [...tabs.map((item) => ({ ...item, selected: false })), tab],
		tab,
	};
}

export function selectTab(tabs: GraphqlTab[], id: string) {
	return tabs.map((tab) => ({ ...tab, selected: tab.id === id }));
}

/**
 * The tabs without `ids`. When the selected tab closes, the nearest open tab
 * to its left takes over (or the first one); closing them all leaves an
 * empty tab, as in the SQL console.
 */
export function closeTabs(tabs: GraphqlTab[], ids: string[]): GraphqlTab[] {
	const closing = new Set(ids);
	const rest = tabs.filter((tab) => !closing.has(tab.id));
	const [first] = rest;
	if (!first) return [openTab([]).tab];
	if (rest.some((tab) => tab.selected)) return rest;
	const selectedIndex = tabs.findIndex((tab) => tab.selected);
	const left = tabs
		.slice(0, Math.max(selectedIndex, 0))
		.filter((tab) => !closing.has(tab.id))
		.at(-1);
	return selectTab(rest, (left ?? first).id);
}

function TabLabel({ tab }: { tab: GraphqlTab }) {
	return (
		<span className="truncate typo-body-xs leading-4!">
			{tabTitle(tab.query)}
		</span>
	);
}

/** Browser-style query tabs, like the SQL console's. */
export function GraphqlActiveTabs({
	tabs,
	setTabs,
	onTabsClosed,
}: {
	tabs: GraphqlTab[];
	setTabs: SetGraphqlTabs;
	onTabsClosed: (ids: string[]) => void;
}) {
	const selectedId = (tabs.find((tab) => tab.selected) ?? tabs[0])?.id;

	const close = (ids: string[]) => {
		if (ids.length === 0) return;
		setTabs(closeTabs(tabs, ids));
		onTabsClosed(ids);
	};
	const select = (id: string) => setTabs(selectTab(tabs, id));
	const closeOnMiddleClick = (event: MouseEvent, id: string) => {
		if (event.button !== 1) return;
		event.preventDefault();
		event.stopPropagation();
		close([id]);
	};

	return (
		<Tabs variant="browser" value={selectedId}>
			<TabsBrowserList
				onReorder={(from, to) =>
					setTabs((previous) => {
						const result = [...previous];
						const [moved] = result.splice(from, 1);
						if (moved) result.splice(to, 0, moved);
						return result;
					})
				}
			>
				{tabs.map((tab, index) => (
					<ContextMenu key={tab.id}>
						<ContextMenuTrigger>
							<TabsTrigger
								value={tab.id}
								{...(tabs.length > 1 && { onClose: () => close([tab.id]) })}
								onClick={() => select(tab.id)}
								onMouseDown={(event) => closeOnMiddleClick(event, tab.id)}
							>
								<TabLabel tab={tab} />
							</TabsTrigger>
						</ContextMenuTrigger>
						<ContextMenuContent className="w-50">
							<ContextMenuItem
								onClick={() =>
									setTabs(
										openTab(tabs, tab.query, tab.variables, tab.headers).tabs,
									)
								}
							>
								Duplicate tab
							</ContextMenuItem>
							<ContextMenuSeparator />
							<ContextMenuItem onClick={() => close([tab.id])}>
								Close tab
							</ContextMenuItem>
							<ContextMenuItem
								onClick={() =>
									close(
										tabs.filter((item) => item.id !== tab.id).map((t) => t.id),
									)
								}
							>
								Close other tabs
							</ContextMenuItem>
							<ContextMenuItem
								onClick={() => close(tabs.slice(0, index).map((t) => t.id))}
							>
								Close tabs to left
							</ContextMenuItem>
							<ContextMenuItem
								onClick={() => close(tabs.slice(index + 1).map((t) => t.id))}
							>
								Close tabs to right
							</ContextMenuItem>
						</ContextMenuContent>
					</ContextMenu>
				))}
			</TabsBrowserList>
			<TabsAddButton onClick={() => setTabs(openTab(tabs).tabs)} />
			<TabsListDropdown
				tabs={tabs.map((tab) => ({
					id: tab.id,
					content: <TabLabel tab={tab} />,
				}))}
				handleTabSelect={select}
				handleCloseTab={(id) => close([id])}
			/>
		</Tabs>
	);
}
