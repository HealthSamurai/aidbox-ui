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
import { generateId, parseHttpRequest, parsePathParams } from "../../utils";

// Styles
export const methodColors = {
	GET: "text-utility-green typo-label-xs",
	POST: "text-utility-yellow typo-label-xs",
	PUT: "text-utility-blue typo-label-xs",
	PATCH: "text-utility-violet typo-label-xs",
	DELETE: "text-utility-red typo-label-xs",
};

const tabPathStyle = "typo-body-xs";

export type TabId = string;

export type Header = {
	id: string;
	name: string;
	value: string;
	enabled?: boolean;
};

export type ResponseData = {
	status: number;
	statusText: string;
	headers: Record<string, string>;
	body: string;
	duration: number;
	mode?: "json" | "yaml";
	redirect?: boolean;
};

export interface Tab {
	id: TabId;
	method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
	path?: string;
	body?: string;
	selected?: boolean;
	headers?: Header[];
	params?: Header[];
	name?: string;
	activeSubTab?: "params" | "headers" | "body" | "raw";
	historyId?: string;
	response?: ResponseData;
	activeResponseTab?: "body" | "headers" | "raw" | "explain";
	/**
	 * Explain pane's inner Tabs (Query / Statement / Execution Plan). Per-tab
	 * so a chosen sub-tab survives Send (which re-mounts ExplainView) and
	 * switching the outer response tab away and back.
	 */
	activeExplainSubTab?: "query" | "statement" | "plan";
}

export const DEFAULT_TAB_ID: TabId = "active-tab-example";

export const DEFAULT_TAB: Tab = {
	id: DEFAULT_TAB_ID,
	method: "GET",
	name: "New request",
	selected: true,
	activeSubTab: "raw",
	headers: [
		{ id: "1", name: "Content-Type", value: "application/json", enabled: true },
		{
			id: "2",
			name: "Accept",
			value: "application/fhir+json",
			enabled: true,
		},
		{ id: "3", name: "", value: "", enabled: true },
	],
	params: [{ id: "1", name: "", value: "", enabled: true }],
};

export function addTab(
	tabs: Tab[],
	setTabs: (val: Tab[] | ((prev: Tab[]) => Tab[])) => void,
) {
	const newTab: Tab = {
		...DEFAULT_TAB,
		id: generateId(),
	};
	setTabs([...tabs.map((t) => ({ ...t, selected: false })), newTab]);
	return newTab;
}

export function addTabFromHistory(
	tabs: Tab[],
	setTabs: (val: Tab[] | ((prev: Tab[]) => Tab[])) => void,
	historyData: {
		method: string;
		path: string;
		headers: Header[];
		params?: Header[];
		body?: string;
		historyId: string;
	},
) {
	// Check if tab with this historyId already exists
	const existingTab = tabs.find(
		(tab) => tab.historyId === historyData.historyId,
	);

	if (existingTab) {
		// Focus existing tab instead of creating new one
		setTabs(tabs.map((t) => ({ ...t, selected: t.id === existingTab.id })));
		return;
	}

	const newTab: Tab = {
		...DEFAULT_TAB,
		id: generateId(),
		method: historyData.method as "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
		path: historyData.path,
		name: `${historyData.method} ${historyData.path}`,
		body: historyData.body || "",
		historyId: historyData.historyId,
		headers: [
			...historyData.headers,
			// Add empty header if not exists
			...(historyData.headers.some((h) => h.name === "" && h.value === "")
				? []
				: [{ id: generateId(), name: "", value: "", enabled: true }]),
		],
		params: historyData.params || [
			{ id: generateId(), name: "", value: "", enabled: true },
		],
	};
	setTabs([...tabs.map((t) => ({ ...t, selected: false })), newTab]);
}

function defaultHeadersFor(body: string): Header[] | undefined {
	if (!body || /^[[{]/.test(body)) return DEFAULT_TAB.headers;
	return DEFAULT_TAB.headers?.map((header) =>
		header.name ? { ...header, value: "text/yaml" } : header,
	);
}

export function openRequest(tabs: Tab[], request: string): Tab[] {
	const parsed = parseHttpRequest(request.trim());
	const method = parsed.method.toUpperCase();
	if (!(method in methodColors) || !parsed.path) return tabs;
	const path = parsed.path.startsWith("/") ? parsed.path : `/${parsed.path}`;
	const existing = tabs.find(
		(tab) =>
			tab.method === method &&
			tab.path === path &&
			(tab.body ?? "") === parsed.body,
	);
	if (existing) {
		return tabs.map((tab) => ({ ...tab, selected: tab.id === existing.id }));
	}
	const newTab: Tab = {
		...DEFAULT_TAB,
		id: generateId(),
		method: method as Tab["method"],
		path,
		params: parsePathParams(path),
		headers: parsed.headers.some((header) => header.name)
			? parsed.headers
			: defaultHeadersFor(parsed.body),
		body: parsed.body,
	};
	return [...tabs.map((tab) => ({ ...tab, selected: false })), newTab];
}

export function forceSelectedTab(tabs: Tab[], tabIndex: number): Tab[] {
	const hasSelected = tabs.some((tab) => tab.selected);
	if (!hasSelected && tabs.length > 0) {
		const safeIndex = Math.min(tabIndex, tabs.length - 1);
		return tabs.map((tab, idx) =>
			idx === safeIndex
				? { ...tab, selected: true }
				: { ...tab, selected: false },
		);
	}
	return tabs;
}

export function removeTab(
	tabs: Tab[],
	tabId: TabId,
	setTabs: (val: Tab[] | ((prev: Tab[]) => Tab[])) => void,
) {
	const newTabs = tabs.filter((tab) => tab.id !== tabId);
	if (newTabs.length === 0) {
		setTabs([DEFAULT_TAB]);
	} else {
		const hasSelected = newTabs.some((tab) => tab.selected);
		let updatedTabs = newTabs;
		if (!hasSelected && newTabs.length > 0) {
			// Find the index of the removed tab in the original array
			const removedTabIndex = tabs.findIndex((tab) => tab.id === tabId);
			// Select the previous tab, or the first tab if removing the first one
			const targetIndex = removedTabIndex > 0 ? removedTabIndex - 1 : 0;
			// Make sure we don't go out of bounds in the new array
			const safeIndex = Math.min(targetIndex, newTabs.length - 1);

			updatedTabs = newTabs.map((tab, idx) =>
				idx === safeIndex
					? { ...tab, selected: true }
					: { ...tab, selected: false },
			);
		}
		setTabs(updatedTabs);
	}
}

function onTabSelect(
	tabId: TabId,
	tabs: Tab[],
	setTabs: (val: Tab[] | ((prev: Tab[]) => Tab[])) => void,
) {
	setTabs(tabs.map((t) => ({ ...t, selected: t.id === tabId })));
}

function TabContent({ tab }: { tab: Tab }) {
	return (
		<span className="flex items-center gap-1 truncate">
			<span className={methodColors[tab.method]}>{tab.method}</span>
			<span className={tabPathStyle}>{tab.path || tab.name}</span>
		</span>
	);
}

type SetTabs = (val: Tab[] | ((prev: Tab[]) => Tab[])) => void;

export function closeOtherTabs(
	tabs: Tab[],
	tabId: TabId,
	setTabs: SetTabs,
): TabId[] {
	const removedIds = tabs.filter((t) => t.id !== tabId).map((t) => t.id);
	const kept = tabs.find((t) => t.id === tabId);
	if (kept) setTabs([{ ...kept, selected: true }]);
	return removedIds;
}

export function closeTabsToLeft(
	tabs: Tab[],
	tabId: TabId,
	setTabs: SetTabs,
): TabId[] {
	const idx = tabs.findIndex((t) => t.id === tabId);
	if (idx === -1) return [];
	const removedIds = tabs.filter((_, i) => i < idx).map((t) => t.id);
	const newTabs = tabs.filter((_, i) => i >= idx);
	setTabs(forceSelectedTab(newTabs, 0));
	return removedIds;
}

export function closeTabsToRight(
	tabs: Tab[],
	tabId: TabId,
	setTabs: SetTabs,
): TabId[] {
	const idx = tabs.findIndex((t) => t.id === tabId);
	if (idx === -1) return [];
	const removedIds = tabs.filter((_, i) => i > idx).map((t) => t.id);
	const newTabs = tabs.filter((_, i) => i <= idx);
	setTabs(forceSelectedTab(newTabs, idx));
	return removedIds;
}

function TabContextMenuContent({
	tab,
	tabs,
	setTabs,
	handleCloseTab,
	onTabsRemoved,
}: {
	tab: Tab;
	tabs: Tab[];
	setTabs: SetTabs;
	handleCloseTab: (tabId: TabId) => void;
	onTabsRemoved?: (tabIds: TabId[]) => void;
}) {
	const handleDuplicateTab = () => {
		const newTab = { ...tab, id: generateId(), selected: true };
		setTabs([...tabs.map((t) => ({ ...t, selected: false })), newTab]);
	};

	return (
		<ContextMenuContent className="w-50">
			<ContextMenuItem onClick={handleDuplicateTab}>
				Duplicate tab
			</ContextMenuItem>
			<ContextMenuSeparator></ContextMenuSeparator>
			<ContextMenuItem onClick={() => handleCloseTab(tab.id)}>
				Close tab
			</ContextMenuItem>
			<ContextMenuItem
				onClick={() => onTabsRemoved?.(closeOtherTabs(tabs, tab.id, setTabs))}
			>
				Close other tabs
			</ContextMenuItem>
			<ContextMenuItem
				onClick={() => onTabsRemoved?.(closeTabsToLeft(tabs, tab.id, setTabs))}
			>
				Close tabs to left
			</ContextMenuItem>
			<ContextMenuItem
				onClick={() => onTabsRemoved?.(closeTabsToRight(tabs, tab.id, setTabs))}
			>
				Close tabs to right
			</ContextMenuItem>
		</ContextMenuContent>
	);
}

export function ActiveTabs({
	tabs,
	setTabs,
	onTabsRemoved,
}: {
	tabs: Tab[];
	setTabs: (val: Tab[] | ((prev: Tab[]) => Tab[])) => void;
	onTabsRemoved?: (tabIds: TabId[]) => void;
}) {
	const selectedTab = tabs.find((tab) => tab.selected)?.id || DEFAULT_TAB_ID;
	const handleCloseTab = (tabId: TabId) => {
		removeTab(tabs, tabId, setTabs);
		onTabsRemoved?.([tabId]);
	};
	const handleTabSelect = (tabId: TabId) => {
		onTabSelect(tabId, tabs, setTabs);
	};

	const handleTabMouseDown = (event: React.MouseEvent, tabId: TabId) => {
		// Middle mouse button (wheel click) - button 1
		if (event.button === 1) {
			event.preventDefault();
			event.stopPropagation();
			handleCloseTab(tabId);
		}
	};

	return (
		<Tabs variant="browser" value={selectedTab}>
			<TabsBrowserList
				onReorder={(from, to) => {
					setTabs((prev) => {
						const result = [...prev];
						const [moved] = result.splice(from, 1);
						if (moved) result.splice(to, 0, moved);
						return result;
					});
				}}
			>
				{tabs.map((tab) => {
					return (
						<ContextMenu key={tab.id}>
							<ContextMenuTrigger>
								<TabsTrigger
									value={tab.id}
									{...(tabs.length > 1 && {
										onClose: () => handleCloseTab(tab.id),
									})}
									onClick={() => handleTabSelect(tab.id)}
									onMouseDown={(event) => handleTabMouseDown(event, tab.id)}
								>
									<TabContent tab={tab} />
								</TabsTrigger>
							</ContextMenuTrigger>
							<TabContextMenuContent
								tab={tab}
								tabs={tabs}
								setTabs={setTabs}
								handleCloseTab={handleCloseTab}
								onTabsRemoved={onTabsRemoved}
							/>
						</ContextMenu>
					);
				})}
			</TabsBrowserList>
			<TabsAddButton onClick={() => addTab(tabs, setTabs)} />
			<TabsListDropdown
				tabs={tabs.map((tab) => ({
					id: tab.id,
					content: <TabContent tab={tab} />,
				}))}
				handleTabSelect={handleTabSelect}
				handleCloseTab={handleCloseTab}
			/>
		</Tabs>
	);
}
