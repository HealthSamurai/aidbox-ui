import { REST_CONSOLE_TABS_KEY } from "../../shared/const";
import { generateId, parsePathParams } from "../../utils";
import { DEFAULT_TAB, type Tab } from "./active-tabs";

export interface RestConsoleRequest {
	method: Tab["method"];
	/** Path with the query string, e.g. `/fhir/Patient?name=john`. */
	path: string;
	body?: string;
}

function storedTabs(): Tab[] {
	try {
		const parsed: unknown = JSON.parse(
			localStorage.getItem(REST_CONSOLE_TABS_KEY) ?? "null",
		);
		return Array.isArray(parsed) ? (parsed as Tab[]) : [DEFAULT_TAB];
	} catch {
		return [DEFAULT_TAB];
	}
}

/**
 * Adds the request to the REST console as a new selected tab. The console
 * reads its tabs from localStorage when it mounts and follows the
 * `local-storage` event while it's open, so navigate to `/rest` afterwards.
 */
export function addRestConsoleTab(request: RestConsoleRequest): void {
	const tab: Tab = {
		...DEFAULT_TAB,
		id: generateId(),
		method: request.method,
		path: request.path,
		name: `${request.method} ${request.path}`,
		body: request.body ?? "",
		activeSubTab: request.body ? "body" : DEFAULT_TAB.activeSubTab,
		headers: DEFAULT_TAB.headers?.map((header) => ({
			...header,
			id: generateId(),
		})),
		params: parsePathParams(request.path),
	};
	const tabs = [
		...storedTabs().map((item) => ({ ...item, selected: false })),
		tab,
	];
	try {
		localStorage.setItem(REST_CONSOLE_TABS_KEY, JSON.stringify(tabs));
	} catch {
		// Storage is full or blocked: the console opens without the new tab.
		return;
	}
	window.dispatchEvent(
		new CustomEvent("local-storage", {
			detail: { key: REST_CONSOLE_TABS_KEY, value: tabs },
		}),
	);
}
