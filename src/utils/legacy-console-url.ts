import { UI_BASE_PATH } from "../shared/const";

const PACKAGE_SECTIONS: Record<string, string> = {
	sd: "StructureDefinition",
	ex: "StructureDefinition",
	op: "OperationDefinition",
	fs: "StructureDefinition",
	sp: "SearchParameter",
	vs: "ValueSet",
	cs: "CodeSystem",
};

const LEGACY_ROUTES: [RegExp, (ids: string[], query: string) => string][] = [
	[/^(?:home)?$/, () => ""],
	[/^rest$/, (_, query) => withParam("/rest", "req", query)],
	[/^db$/, (_, query) => withParam("/db-console", "query", query)],
	[/^queries-db$/, () => "/database?tab=queries"],
	[/^tables$/, () => "/database"],
	[/^tables\/([^/]+)$/, ([table]) => `/database/schema/public/${table}`],
	[/^sof$/, () => "/analytics"],
	[/^settings(?:\/[^/]+)?$/, () => "/settings"],
	[/^iam\/audit-log$/, () => "/audit-events"],
	[/^(notebooks|notebooks\/new|ig|ig\/add)$/, ([page]) => `/${page}`],
	[/^notebooks\/explore$/, (_, query) => publishedNotebookPath(query)],
	[/^notebooks\/([^/]+)$/, ([id]) => `/notebooks/${id}`],
	[
		/^ig\/([^/]+)\/(sd|ex|op|fs|sp|vs|cs)\/([^/]+)$/,
		([packageId, section = "", id]) =>
			`/ig/${packageId}/resource/${PACKAGE_SECTIONS[section]}/${id}`,
	],
	[/^ig\/([^/]+)/, ([packageId]) => `/ig/${packageId}`],
	[/^(?:entities|resource-types|resources|resources-v2)$/, () => "/resource"],
	[
		/^(?:resources|resources-v2)\/([^/]+)/,
		([type], query) => resourceListPath(type, query),
	],
	[
		/^(?:entities|resource-types|iam\/auth|iam\/access-control)\/([^/]+)$/,
		([type], query) => resourceListPath(type, query),
	],
	[
		/^(?:entities|resource-types|iam\/auth|iam\/access-control)\/([^/]+)\/(?:legacy-)?new$/,
		([type]) => `/resource/${type}/create`,
	],
	[
		/^(?:entities|resource-types|iam\/auth|iam\/access-control)\/([^/]+)\/([^/]+)$/,
		([type, id]) => `/resource/${type}/edit/${id}`,
	],
];

function normalizeEncoding(text: string): string {
	try {
		return encodeURIComponent(decodeURIComponent(text));
	} catch {
		return encodeURIComponent(text);
	}
}

function getParam(query: string, name: string): string {
	const pair = query.split("&").find((item) => item.startsWith(`${name}=`));
	return normalizeEncoding(pair?.slice(name.length + 1) ?? "");
}

function withParam(path: string, name: string, query: string): string {
	const value = getParam(query, name);
	return value ? `${path}?${name}=${value}` : path;
}

function publishedNotebookPath(query: string): string {
	const url = getParam(query, "path");
	const id = url.split("%2F").at(-1);
	return id ? `/notebooks/${id}?path=${url}` : "/notebooks";
}

function resourceListPath(type: string | undefined, query: string): string {
	const searchQuery = query
		.split("&")
		.filter((item) => item && !/^(?:__|_view=|_api=)/.test(item))
		.join("&");
	return searchQuery
		? `/resource/${type}?searchQuery=${encodeURIComponent(btoa(searchQuery))}`
		: `/resource/${type}`;
}

export function legacyConsolePath({
	pathname,
	hash,
}: Pick<Location, "pathname" | "hash">): string | undefined {
	if (!hash || pathname.replace(/\/$/, "") !== UI_BASE_PATH) return undefined;
	const [rawPath = "", query = ""] = hash.slice(1).split(/\?(.*)/s);
	const path = rawPath
		.split("/")
		.filter(Boolean)
		.map(normalizeEncoding)
		.join("/")
		.replace(/\/access-policy(?:\/dev-tool(?=\/))?(?=\/|$)/, "/AccessPolicy");
	for (const [pattern, target] of LEGACY_ROUTES) {
		const match = path.match(pattern);
		if (match) return target(match.slice(1), query);
	}
	return undefined;
}
