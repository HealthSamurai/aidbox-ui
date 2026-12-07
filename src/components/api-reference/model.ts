import {
	AIDBOX_DOCS,
	type ApiSection,
	INTERACTIONS,
	SECTIONS,
	sectionIdFor,
	UNTAGGED_MODULES,
} from "./catalog";

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export type PathSegment =
	| { kind: "literal"; value: string }
	| { kind: "param"; name: string; wildcard: boolean };

/**
 * A parameter's name as the page shows it. Inside a path, the slash in
 * `resource/type` reads as another segment, so it becomes `resource-type`.
 * Logic keeps the routing table's names.
 */
export function paramLabel(name: string): string {
	return name.replaceAll("/", "-");
}

/** A route of Aidbox's routing table (`GET /$routes`). */
export interface ApiRoute {
	/** The id of the route's Operation. */
	id: string;
	method: HttpMethod;
	segments: PathSegment[];
	/** The path with parameters as `{name}`. */
	path: string;
	module?: string;
	/** The handler. */
	action?: string;
	description?: string;
	/** The page or section of the Aidbox documentation about the route's operation. */
	docsUrl?: string;
	/** Served without authorization. */
	isPublic: boolean;
	/** Defined in Aidbox's code rather than by an Operation resource or an App. */
	builtIn: boolean;
}

/**
 * Where a route sits: under `/fhir` or at the root, optionally scoped to an
 * Organization (`/Organization/{organization/id}/fhir|aidbox`). The root and
 * `/aidbox` serve Aidbox's own format; the page shows them only for
 * operations that have no FHIR route.
 */
export type VariantKind = "fhir" | "aidbox" | "org-fhir" | "org-aidbox" | "org";

const VARIANT_ORDER: VariantKind[] = [
	"fhir",
	"aidbox",
	"org-fhir",
	"org-aidbox",
	"org",
];

export interface ApiVariant {
	kind: VariantKind;
	route: ApiRoute;
}

export function isOrganizationScoped(variant: ApiVariant): boolean {
	return variant.kind.startsWith("org");
}

/** A FHIR operation (`$name`) and where it's invoked. */
export interface FhirOperationRef {
	code: string;
	/** Unset when the path takes any resource type. */
	resourceType?: string;
	level: "system" | "type" | "instance";
}

/**
 * An operation of the API: the routes that do the same thing in the FHIR and
 * Aidbox formats and for an Organization, merged into one entry.
 */
export interface ApiOperation {
	/** The id of the primary route; links and history use it. */
	key: string;
	method: HttpMethod;
	/** The path without the organization and format prefixes. */
	corePath: string;
	/** All its routes: FHIR first, then the root, then the Organization ones. */
	variants: ApiVariant[];
	/**
	 * The routes the page shows: the FHIR ones, or the others when there's no
	 * FHIR route. The same operation in Aidbox's format isn't shown.
	 */
	endpoints: ApiVariant[];
	primary: ApiRoute;
	sectionId: string;
	/** Name of a FHIR RESTful interaction, e.g. "Read". */
	title?: string;
	summary?: string;
	/** The interaction in the FHIR specification. */
	specUrl?: string;
	/**
	 * Its page in the Aidbox documentation: the `docsUrl` of a route, FHIR
	 * first, else the interaction's page in the catalog, else the section's.
	 */
	docsUrl?: string;
	fhirOperation?: FhirOperationRef;
	isPublic: boolean;
	/** Filter tags: the section id and `public`. */
	tags: string[];
	/** Lowercase text the search matches. */
	searchText: string;
}

export interface ApiReference {
	operations: ApiOperation[];
	sections: ApiSection[];
	routeCount: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHttpMethod(value: string): value is HttpMethod {
	return (HTTP_METHODS as readonly string[]).includes(value);
}

function toSegment(raw: unknown): PathSegment | undefined {
	if (typeof raw === "string") return { kind: "literal", value: raw };
	if (!isRecord(raw) || typeof raw.name !== "string") return undefined;
	if (typeof raw.const === "string")
		return { kind: "literal", value: raw.const };
	return { kind: "param", name: raw.name, wildcard: raw.name.endsWith("*") };
}

function pathOf(segments: PathSegment[]): string {
	return `/${segments
		.map((segment) =>
			segment.kind === "literal" ? segment.value : `{${segment.name}}`,
		)
		.join("/")}`;
}

function stringField(
	node: Record<string, unknown>,
	key: string,
): string | undefined {
	const value = node[key];
	return typeof value === "string" && value.trim() !== ""
		? value.trim()
		: undefined;
}

/**
 * A field holding a web page's URL. An Operation resource or an App defines
 * its own routes, so other schemes, `javascript:` among them, are dropped.
 */
function webUrlField(
	node: Record<string, unknown>,
	key: string,
): string | undefined {
	const value = stringField(node, key);
	if (!value) return undefined;
	try {
		const { protocol } = new URL(value);
		return protocol === "https:" || protocol === "http:" ? value : undefined;
	} catch {
		return undefined;
	}
}

function toRoute(node: Record<string, unknown>): ApiRoute | undefined {
	const [rawMethod, ...rawSegments] = node.request as unknown[];
	const method = typeof rawMethod === "string" ? rawMethod.toUpperCase() : "";
	if (!isHttpMethod(method)) return undefined;
	const segments: PathSegment[] = [];
	for (const raw of rawSegments) {
		const segment = toSegment(raw);
		if (!segment) return undefined;
		segments.push(segment);
	}
	const path = pathOf(segments);
	return {
		id: stringField(node, "id") ?? `${method} ${path}`,
		method,
		segments,
		path,
		module: stringField(node, "module"),
		action: stringField(node, "action"),
		description: stringField(node, "description") ?? stringField(node, "desc"),
		docsUrl: webUrlField(node, "docsUrl"),
		isPublic: node.public === true,
		builtIn: node._source === "code",
	};
}

/**
 * The routes of a routing tree: a node with a `request` is a route, any other
 * node is a level of the path.
 */
export function collectRoutes(tree: unknown): ApiRoute[] {
	const routes: ApiRoute[] = [];
	const pending: unknown[] = [tree];
	while (pending.length > 0) {
		const node = pending.pop();
		if (!isRecord(node)) continue;
		if (Array.isArray(node.request)) {
			const route = toRoute(node);
			if (route) routes.push(route);
			continue;
		}
		pending.push(...Object.values(node));
	}
	return routes;
}

function isLiteral(segment: PathSegment | undefined, value: string): boolean {
	return segment?.kind === "literal" && segment.value === value;
}

/** The kind of a route and its path without the prefixes. */
function splitVariant(segments: PathSegment[]): {
	kind: VariantKind;
	core: PathSegment[];
} {
	const [first, second] = segments;
	const scoped =
		isLiteral(first, "Organization") &&
		second?.kind === "param" &&
		second.name === "organization/id";
	const rest = scoped ? segments.slice(2) : segments;
	const format = isLiteral(rest[0], "fhir")
		? "fhir"
		: isLiteral(rest[0], "aidbox")
			? "aidbox"
			: undefined;
	const core = format ? rest.slice(1) : rest;
	if (!scoped) return { kind: format === "fhir" ? "fhir" : "aidbox", core };
	if (format === "fhir") return { kind: "org-fhir", core };
	return { kind: format === "aidbox" ? "org-aidbox" : "org", core };
}

/** Routes that differ only in parameter names merge, e.g. `{id}` and `{resource/id}`. */
function skeletonOf(segments: PathSegment[]): string {
	return `/${segments
		.map((segment) => {
			if (segment.kind === "literal") return segment.value;
			return segment.wildcard ? "{*}" : "{}";
		})
		.join("/")}`;
}

const RESOURCE_TYPE = /^[A-Z][A-Za-z0-9]*$/;

function isResourceTypeParam(segment: PathSegment | undefined): boolean {
	return (
		segment?.kind === "param" &&
		(segment.name === "resource/type" || segment.name === "resource-type")
	);
}

/**
 * The FHIR operation a path invokes: `/$name` on the system, `/Type/$name` on
 * a type, `/Type/{id}/$name` on an instance.
 */
function fhirOperationOf(core: PathSegment[]): FhirOperationRef | undefined {
	const last = core.at(-1);
	if (last?.kind !== "literal" || !/^\$[a-z]/.test(last.value))
		return undefined;
	const code = last.value.slice(1);
	const [type, id, ...extra] = core.slice(0, -1);
	if (!type) return { code, level: "system" };
	if (extra.length > 0) return undefined;
	const typeName = type.kind === "literal" ? type.value : undefined;
	if (typeName ? !RESOURCE_TYPE.test(typeName) : !isResourceTypeParam(type))
		return undefined;
	if (id && id.kind !== "param") return undefined;
	return {
		code,
		...(typeName ? { resourceType: typeName } : {}),
		level: id ? "instance" : "type",
	};
}

function searchTextOf(
	variants: ApiVariant[],
	parts: (string | undefined)[],
): string {
	const fields = variants.flatMap(({ route }) => [
		route.method,
		route.path,
		route.id,
		route.action,
		route.module,
		route.description,
	]);
	return [...fields, ...parts]
		.filter((part): part is string => !!part)
		.join("\n")
		.toLowerCase();
}

const METHOD_ORDER: Record<HttpMethod, number> = {
	GET: 0,
	POST: 1,
	PUT: 2,
	PATCH: 3,
	DELETE: 4,
};

const INTERACTION_ORDER = Object.keys(INTERACTIONS);
const SECTION_ORDER = SECTIONS.map((section) => section.id);

function interactionRank(operation: ApiOperation): number {
	const rank = INTERACTION_ORDER.indexOf(
		`${operation.method} ${operation.corePath}`,
	);
	return rank === -1 ? INTERACTION_ORDER.length : rank;
}

/**
 * By section; in a section, the FHIR interactions first, in the catalog's
 * order, then by path.
 */
function compareOperations(a: ApiOperation, b: ApiOperation): number {
	const section =
		SECTION_ORDER.indexOf(a.sectionId) - SECTION_ORDER.indexOf(b.sectionId);
	if (section !== 0) return section;
	const rank = interactionRank(a) - interactionRank(b);
	if (rank !== 0) return rank;
	if (a.corePath !== b.corePath) return a.corePath < b.corePath ? -1 : 1;
	return METHOD_ORDER[a.method] - METHOD_ORDER[b.method];
}

function isFhir(variant: ApiVariant): boolean {
	return variant.kind === "fhir" || variant.kind === "org-fhir";
}

function toOperation(variants: ApiVariant[]): ApiOperation | undefined {
	variants.sort(
		(a, b) => VARIANT_ORDER.indexOf(a.kind) - VARIANT_ORDER.indexOf(b.kind),
	);
	const endpoints = variants.some(isFhir) ? variants.filter(isFhir) : variants;
	const [first] = endpoints;
	if (!first) return undefined;
	const primary = first.route;
	const core = splitVariant(primary.segments).core;
	const corePath = pathOf(core);
	const catalogKey = `${primary.method} ${corePath}`;
	const interaction = INTERACTIONS[catalogKey];
	const sectionId = sectionIdFor(
		core.map((segment) =>
			segment.kind === "literal" ? segment.value : `{${segment.name}}`,
		),
		primary.module ??
			variants.find((variant) => variant.route.module)?.route.module,
		primary.method,
	);
	const section = SECTIONS.find((item) => item.id === sectionId);
	const summary =
		interaction?.summary ??
		variants.find((variant) => variant.route.description)?.route.description;
	const isPublic = endpoints.every((variant) => variant.route.isPublic);
	const routeDocs = variants.find((variant) => variant.route.docsUrl)?.route
		.docsUrl;
	const docs = interaction?.docs ?? section?.docs;
	return {
		key: primary.id,
		method: primary.method,
		corePath,
		variants,
		endpoints,
		primary,
		sectionId,
		title: interaction?.title,
		summary,
		specUrl: interaction?.spec,
		docsUrl: routeDocs ?? (docs ? `${AIDBOX_DOCS}${docs}` : undefined),
		fhirOperation: fhirOperationOf(core),
		isPublic,
		tags: isPublic ? [sectionId, "public"] : [sectionId],
		searchText: searchTextOf(variants, [
			interaction?.title,
			summary,
			section?.title,
		]),
	};
}

/** The operations of the routing table, merged and sorted, and their sections. */
export function buildReference(routes: ApiRoute[]): ApiReference {
	const groups = new Map<string, ApiVariant[]>();
	for (const route of routes) {
		const { kind, core } = splitVariant(route.segments);
		const key = `${route.method} ${skeletonOf(core)}`;
		const group = groups.get(key) ?? [];
		group.push({ kind, route });
		groups.set(key, group);
	}
	const operations = [...groups.values()]
		.flatMap((variants) => toOperation(variants) ?? [])
		.sort(compareOperations);
	const used = new Set(operations.map((operation) => operation.sectionId));
	return {
		operations,
		sections: SECTIONS.filter((section) => used.has(section.id)),
		routeCount: routes.length,
	};
}

// ─── Search ─────────────────────────────────────────────────────────────────

export interface Filters {
	query: string;
	/**
	 * Tags an operation must have: a section id, the module of the route to
	 * show, `public` or a method.
	 */
	tags: string[];
}

/** The route's module as a tag; some modules have none. */
function moduleTag(route: ApiRoute): string | undefined {
	const module = route.module?.toLowerCase();
	return module && !UNTAGGED_MODULES.has(module) ? module : undefined;
}

/**
 * The tags of an operation shown by one of its routes: the section, the
 * route's module, `public`. The module is the route's: the FHIR read comes
 * from `fhir-fhir-schema`, which has no tag, its Organization-scoped route
 * from `multitenancy`.
 */
export function tagsOf(operation: ApiOperation, variant: ApiVariant): string[] {
	const tags = [
		operation.sectionId,
		moduleTag(variant.route),
		...operation.tags,
	];
	return [...new Set(tags.filter((tag): tag is string => !!tag))];
}

/** A route that serves a URL typed into the search box. */
export interface UrlMatch {
	operation: ApiOperation;
	variant: ApiVariant;
	/** The whole URL matches, rather than its beginning. */
	exact: boolean;
	/** Literal segments that matched: more is more specific. */
	score: number;
	/** For each segment of the URL, whether a literal segment matched it. */
	literals: boolean[];
}

export interface TextMatch {
	operation: ApiOperation;
	/** The endpoint whose path or id has the most of the words. */
	endpoint: ApiVariant;
}

export type SearchResult =
	| { mode: "text"; matches: TextMatch[] }
	| { mode: "url"; path: string; matches: UrlMatch[] };

interface UrlQuery {
	method?: HttpMethod;
	path: string;
	segments: string[];
	/** The last segment may be incomplete: the user is still typing it. */
	partialLast: boolean;
}

function decodeSegment(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch {
		return segment;
	}
}

function pathOfTarget(target: string, baseUrl: string): string | undefined {
	if (target.startsWith("/")) return target;
	if (!/^https?:\/\//i.test(target)) return undefined;
	const base = baseUrl.replace(/\/+$/, "");
	if (base && target.startsWith(base)) return target.slice(base.length) || "/";
	try {
		return new URL(target).pathname;
	} catch {
		return undefined;
	}
}

/**
 * A query that is a path or a URL, optionally after a method:
 * `/fhir/Patient/123`, `GET /fhir/Patient`, `http://localhost:8765/$version`.
 */
function parseUrlQuery(query: string, baseUrl: string): UrlQuery | undefined {
	const match = /^(?:([A-Za-z]+)\s+)?(\S+)$/.exec(query.trim());
	if (!match) return undefined;
	const [, rawMethod, rawTarget = ""] = match;
	const method = rawMethod?.toUpperCase();
	if (method !== undefined && !isHttpMethod(method)) return undefined;
	const target = pathOfTarget(rawTarget, baseUrl);
	if (target === undefined) return undefined;
	const path = target.split(/[?#]/)[0] ?? "/";
	return {
		...(method ? { method } : {}),
		path,
		segments: path.split("/").filter(Boolean).map(decodeSegment),
		partialLast: !path.endsWith("/"),
	};
}

function matchLiteral(
	expected: string,
	actual: string,
	partial: boolean,
): "full" | "partial" | undefined {
	if (expected === actual) return "full";
	return partial && actual !== "" && expected.startsWith(actual)
		? "partial"
		: undefined;
}

/** How a route matches the URL: whole, only its beginning, or not at all. */
function matchRoute(
	segments: PathSegment[],
	url: UrlQuery,
): Pick<UrlMatch, "exact" | "score" | "literals"> | undefined {
	let score = 0;
	let complete = true;
	const literals: boolean[] = [];
	for (const [index, actual] of url.segments.entries()) {
		const segment = segments[index];
		if (!segment) return undefined;
		if (segment.kind === "param") {
			if (segment.wildcard) {
				// The wildcard takes the rest of the URL.
				while (literals.length < url.segments.length) literals.push(false);
				return { exact: true, score, literals };
			}
			// `$expand` names an operation, not an id: `PUT /fhir/{type}/{id}`
			// doesn't serve `/fhir/ValueSet/$expand`.
			if (actual.startsWith("$")) return undefined;
			literals.push(false);
			continue;
		}
		const last = index === url.segments.length - 1;
		const literal = matchLiteral(
			segment.value,
			actual,
			last && url.partialLast,
		);
		if (!literal) return undefined;
		literals.push(true);
		if (literal === "full") score += 1;
		else complete = false;
	}
	return {
		exact: complete && segments.length === url.segments.length,
		score,
		literals,
	};
}

/**
 * The router tries literal segments before parameters, from the left:
 * `/fhir/Binary/1` goes to `/fhir/Binary/{id}`, not `/fhir/{type}/{id}`, and
 * `/fhir/Patient/1` to `/fhir/{type}/{id}`, not `/{type}/{id}/{compartment}`.
 */
function comparePrecedence(a: boolean[], b: boolean[]): number {
	const length = Math.max(a.length, b.length);
	for (let index = 0; index < length; index++) {
		const left = a[index] ?? false;
		const right = b[index] ?? false;
		if (left !== right) return left ? -1 : 1;
	}
	return 0;
}

function compareMatches(a: UrlMatch, b: UrlMatch): number {
	if (a.exact !== b.exact) return a.exact ? -1 : 1;
	if (a.score !== b.score) return b.score - a.score;
	return a.variant.route.segments.length - b.variant.route.segments.length;
}

/** Whether the operation, shown by the route, has all the tags. */
function matchesFilters(
	operation: ApiOperation,
	variant: ApiVariant,
	filters: Filters,
): boolean {
	const method = operation.method.toLowerCase();
	const module = moduleTag(variant.route);
	return filters.tags.every(
		(tag) => tag === method || tag === module || operation.tags.includes(tag),
	);
}

/**
 * The operations whose routes serve the URL or begin with it, each with its
 * best route. Of the routes that take the whole URL with the same method, only
 * the one the router picks counts; the filters apply after that, so a hidden
 * operation doesn't make another one look like it serves the URL.
 */
function searchUrl(
	operations: ApiOperation[],
	url: UrlQuery,
	filters: Filters,
): UrlMatch[] {
	const candidates: UrlMatch[] = [];
	for (const operation of operations) {
		for (const variant of operation.variants) {
			const match = matchRoute(variant.route.segments, url);
			if (match) candidates.push({ operation, variant, ...match });
		}
	}
	const picked = new Map<HttpMethod, boolean[]>();
	for (const candidate of candidates) {
		if (!candidate.exact) continue;
		const best = picked.get(candidate.operation.method);
		if (!best || comparePrecedence(candidate.literals, best) < 0)
			picked.set(candidate.operation.method, candidate.literals);
	}
	const best = new Map<ApiOperation, UrlMatch>();
	for (const candidate of candidates) {
		const { operation } = candidate;
		if (!matchesFilters(operation, candidate.variant, filters)) continue;
		if (url.method && operation.method !== url.method) continue;
		const winner = picked.get(operation.method);
		if (
			candidate.exact &&
			winner &&
			comparePrecedence(candidate.literals, winner) !== 0
		)
			continue;
		const current = best.get(operation);
		if (!current || compareMatches(candidate, current) < 0)
			best.set(operation, candidate);
	}
	return [...best.values()].sort(compareMatches);
}

/**
 * The operations that pass the filters. A query that is a path or a URL finds
 * the routes that serve it; any other query matches words in the path,
 * names, descriptions and handlers, and in `extraText`, e.g. the title of
 * the operation's FHIR OperationDefinition.
 */
export function searchOperations(
	operations: ApiOperation[],
	filters: Filters,
	baseUrl: string,
	extraText?: (operation: ApiOperation) => string | undefined,
): SearchResult {
	const url = parseUrlQuery(filters.query, baseUrl);
	if (url) {
		return {
			mode: "url",
			path: url.path,
			matches: searchUrl(operations, url, filters),
		};
	}
	const words = filters.query.toLowerCase().split(/\s+/).filter(Boolean);
	const textOf = (operation: ApiOperation) => {
		const extra = extraText?.(operation);
		return extra
			? `${operation.searchText}\n${extra.toLowerCase()}`
			: operation.searchText;
	};
	return {
		mode: "text",
		matches: operations.flatMap((operation) => {
			if (!words.every((word) => textOf(operation).includes(word))) return [];
			const endpoint = matchingEndpoint(operation, words, (candidate) =>
				matchesFilters(operation, candidate, filters),
			);
			return endpoint ? [{ operation, endpoint }] : [];
		}),
	};
}

/**
 * The endpoint to show for the words: of those that pass the filters, the
 * first one whose path or id has the most of them, so `org` shows the
 * Organization-scoped path and `#multitenancy` the route of that module.
 */
function matchingEndpoint(
	operation: ApiOperation,
	words: string[],
	passes: (endpoint: ApiVariant) => boolean,
): ApiVariant | undefined {
	let best: ApiVariant | undefined;
	let bestCount = -1;
	for (const endpoint of operation.endpoints) {
		if (!passes(endpoint)) continue;
		const text = `${endpoint.route.path}\n${endpoint.route.id}`.toLowerCase();
		const count = words.filter((word) => text.includes(word)).length;
		if (count > bestCount) {
			best = endpoint;
			bestCount = count;
		}
	}
	return best;
}

/** The operation a link names by the id of any of its routes. */
export function findOperation(
	operations: ApiOperation[],
	id: string | undefined,
): { operation: ApiOperation; variant: ApiVariant } | undefined {
	if (!id) return undefined;
	for (const operation of operations) {
		const variant = operation.variants.find(({ route }) => route.id === id);
		if (variant) return { operation, variant };
	}
	return undefined;
}
