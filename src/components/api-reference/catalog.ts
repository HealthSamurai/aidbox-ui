/**
 * Hand-written knowledge the routing table lacks: sections to browse by,
 * docs for the FHIR RESTful interactions and the common path parameters.
 * A route the catalog doesn't know still appears, under its module's section
 * or under "Other".
 */

/** The Aidbox documentation; the `docs` of sections and interactions are its pages. */
export const AIDBOX_DOCS = "https://www.health-samurai.io/docs/aidbox/";

export interface ApiSection {
	id: string;
	title: string;
	description: string;
	/** Its page in the Aidbox documentation, e.g. `api/bulk-api`. */
	docs?: string;
}

export const SECTIONS: ApiSection[] = [
	{
		id: "rest",
		title: "REST API",
		description:
			"Create, read, update, delete, search and history of resources, transactions, validation.",
		docs: "api/rest-api",
	},
	{
		id: "bulk",
		title: "Bulk data",
		description:
			"FHIR $export, $import and $load of NDJSON, $dump of resources and query results.",
		docs: "api/bulk-api",
	},
	{
		id: "sql",
		title: "SQL and analytics",
		description:
			"SQL queries, ViewDefinitions, SQL on FHIR, materializations, measures and custom queries.",
		docs: "modules/sql-on-fhir",
	},
	{
		id: "graphql",
		title: "GraphQL and RPC",
		description: "The GraphQL endpoint and Aidbox RPC.",
		docs: "api/graphql-api",
	},
	{
		id: "terminology",
		title: "Terminology",
		description:
			"ValueSet expansion, CodeSystem lookup, code validation, ConceptMap translation, concept import.",
		docs: "terminology-module/overview",
	},
	{
		id: "forms",
		title: "Forms",
		description:
			"Structured Data Capture: questionnaires, responses, population, extraction, rendering and sharing.",
		docs: "reference/aidbox-forms-reference",
	},
	{
		id: "auth",
		title: "Authentication",
		description:
			"OAuth 2.0, OpenID Connect and SMART endpoints, login pages, sessions, identity providers, SCIM.",
		docs: "access-control/access-control",
	},
	{
		id: "subscriptions",
		title: "Subscriptions",
		description: "Topic-based subscriptions, notifications and their delivery.",
		docs: "modules/topic-based-subscriptions",
	},
	{
		id: "multitenancy",
		title: "Multitenancy",
		description:
			"Organization-scoped API: requests that work with the data of one Organization.",
		docs: "access-control/authorization/scoped-api/organization-based-hierarchical-access-control",
	},
	{
		id: "packages",
		title: "FHIR packages",
		description:
			"Install and upload FHIR packages, resolve canonical URLs, FHIR schemas.",
		docs: "reference/package-registry-api",
	},
	{
		id: "apps",
		title: "Apps",
		description: "Register Aidbox Apps and the operations they provide.",
		docs: "developer-experience/apps",
	},
	{
		id: "integrations",
		title: "Integrations",
		description: "HL7 v2, X12, mappings, the workflow engine and MCP.",
		docs: "modules/integration-toolkit",
	},
	{
		id: "storage",
		title: "Cloud storage",
		description:
			"Signed URLs for files in AWS S3, Azure Blob Storage and Google Cloud Storage.",
	},
	{
		id: "system",
		title: "System",
		description:
			"Health, version, metrics, logs, configuration, settings, caches, sequences, encryption, async operations.",
	},
	{
		id: "other",
		title: "Other",
		description: "Operations of modules this page doesn't know.",
	},
];

/**
 * Modules without a tag: `fhir-fhir-schema` serves the FHIR REST API, so its
 * tag would only repeat `#rest`.
 */
export const UNTAGGED_MODULES = new Set(["fhir-fhir-schema"]);

const SECTION_BY_MODULE: Record<string, string> = {
	"fhir-fhir-schema": "rest",
	"proto-aidbox-api": "rest",
	"bulk-fhir-export": "bulk",
	"sql-on-fhir": "sql",
	module: "terminology",
	sdc2: "forms",
	auth: "auth",
	subs: "subscriptions",
	multitenancy: "multitenancy",
	"aidbox-apps": "apps",
	mapper: "integrations",
	"hl7v2-in": "integrations",
	awf: "integrations",
	mcp: "integrations",
	aws: "storage",
	azure: "storage",
	gsapi: "storage",
	settings: "system",
	box: "system",
	proto: "system",
};

/** A literal segment decides the section whatever the module. */
const SECTION_BY_SEGMENT: [string, RegExp][] = [
	["system", /^(PGSequence|\$etags-cache)$/],
	["rest", /^\$batch-validate$/],
	["terminology", /^terminology$/],
	[
		"bulk",
		/^\$(export|export-status|export-wf|export-status-wf|import|load|dump|dump-csv|dump-sql|copy)$/,
	],
	[
		"sql",
		/^(\$sql|\$psql|\$psql-cancel|\$notebook-psql|\$query|\$sqlquery-run|SearchQuery|stats|\$index-for-sorting)$/,
	],
	["graphql", /^(\$graphql|rpc)$/],
	[
		"subscriptions",
		/^(Subscription|SubsSubscription|SubsNotification|AidboxTopicDestination|Notification|subs)$/,
	],
	[
		"packages",
		/^(ig|FHIRSchema|\$upload-fhir-npm-packages|__fhir-npm-package-upload-logs-ws|\$current-canonical|\$fhir-package-install|\$fhir-package-uninstall)$/,
	],
	["auth", /^(auth|scim|\.well-known|IdentityProvider)$/],
	["integrations", /^(x12|Mapping|Hl7v2Message)$/],
];

/**
 * Operations of the catch-all modules that belong to the REST API: operations
 * on a type or an instance, transactions, the capability statement, format
 * conversion.
 */
function isRestExtension(core: string[], method: string): boolean {
	const [first] = core;
	if (first === undefined) return method !== "GET";
	return (
		first === "metadata" ||
		first === "$to-format" ||
		first === "alpha" ||
		/^([A-Z]|\{resource)/.test(first)
	);
}

/**
 * The section of a route, from the segments of its path without the
 * organization and format prefixes (`core`, parameters as `{name}`), its
 * module and method.
 */
export function sectionIdFor(
	core: string[],
	module: string | undefined,
	method: string,
): string {
	for (const [id, pattern] of SECTION_BY_SEGMENT) {
		if (core.some((segment) => pattern.test(segment))) return id;
	}
	const byModule = module ? SECTION_BY_MODULE[module] : undefined;
	if (byModule === "system" && isRestExtension(core, method)) return "rest";
	return byModule ?? "other";
}

export interface InteractionDoc {
	title: string;
	summary: string;
	/** The interaction in the FHIR RESTful API specification. */
	spec?: string;
	/** Its page in the Aidbox documentation, e.g. `api/rest-api/crud/read`. */
	docs?: string;
}

const FHIR_HTTP = "https://hl7.org/fhir/R4/http.html";

/**
 * The FHIR RESTful interactions, by method and path without the organization
 * and format prefixes. The same paths serve FHIR (`/fhir`) and Aidbox formats.
 * The REST API section lists them first, in this order.
 */
export const INTERACTIONS: Record<string, InteractionDoc> = {
	"GET /{resource/type}/{resource/id}": {
		title: "Read",
		summary: "Read the current version of a resource.",
		spec: `${FHIR_HTTP}#read`,
		docs: "api/rest-api/crud/read",
	},
	"GET /{resource/type}/{resource/id}/_history/{resource/vid}": {
		title: "Read a version",
		summary: "Read a version of a resource by its version id (vread).",
		spec: `${FHIR_HTTP}#vread`,
		docs: "api/rest-api/crud/read",
	},
	"GET /{resource/type}": {
		title: "Search",
		summary:
			"Search resources of a type. Search parameters go in the query string.",
		spec: `${FHIR_HTTP}#search`,
		docs: "api/rest-api/fhir-search",
	},
	"POST /{resource/type}/_search": {
		title: "Search with POST",
		summary:
			"Search with the parameters in an application/x-www-form-urlencoded body instead of the query string.",
		spec: `${FHIR_HTTP}#search`,
		docs: "api/rest-api/fhir-search",
	},
	"GET /{resource/type}/{resource/id}/{resource/compartment-type}": {
		title: "Compartment search",
		summary:
			"Search resources of a type in a compartment, e.g. the Observations of a Patient.",
	},
	"POST /{resource/type}": {
		title: "Create",
		summary:
			"Create a resource; the server assigns its id. With an If-None-Exist header, the create is conditional.",
		spec: `${FHIR_HTTP}#create`,
		docs: "api/rest-api/crud/create",
	},
	"PUT /{resource/type}/{resource/id}": {
		title: "Update",
		summary:
			"Replace a resource, or create it with this id when it doesn't exist.",
		spec: `${FHIR_HTTP}#update`,
		docs: "api/rest-api/crud/update",
	},
	"PUT /{resource/type}": {
		title: "Conditional update",
		summary:
			"Update the resource found by the search parameters in the query string, or create it when none is found.",
		spec: `${FHIR_HTTP}#cond-update`,
		docs: "api/rest-api/crud/update",
	},
	"PATCH /{resource/type}/{resource/id}": {
		title: "Patch",
		summary: "Change part of a resource.",
		spec: `${FHIR_HTTP}#patch`,
		docs: "api/rest-api/crud/patch",
	},
	"PATCH /{resource/type}": {
		title: "Conditional patch",
		summary:
			"Patch the resource found by the search parameters in the query string.",
		spec: `${FHIR_HTTP}#patch`,
		docs: "api/rest-api/crud/patch",
	},
	"DELETE /{resource/type}/{resource/id}": {
		title: "Delete",
		summary: "Delete a resource.",
		spec: `${FHIR_HTTP}#delete`,
		docs: "api/rest-api/crud/delete",
	},
	"DELETE /{resource/type}": {
		title: "Conditional delete",
		summary:
			"Delete the resource found by the search parameters in the query string.",
		spec: `${FHIR_HTTP}#3.1.0.7.1`,
		docs: "api/rest-api/crud/delete",
	},
	"GET /{resource/type}/{resource/id}/_history": {
		title: "History",
		summary: "Versions of a resource, newest first.",
		spec: `${FHIR_HTTP}#history`,
		docs: "api/rest-api/history",
	},
	"GET /{resource/type}/_history": {
		title: "Type history",
		summary: "Changes to the resources of a type, newest first.",
		spec: `${FHIR_HTTP}#history`,
		docs: "api/rest-api/history",
	},
	"POST /": {
		title: "Transaction or batch",
		summary: "Process a Bundle of type transaction or batch.",
		spec: `${FHIR_HTTP}#transaction`,
		docs: "api/batch-transaction",
	},
	"GET /metadata": {
		title: "Capability statement",
		summary:
			"The server's CapabilityStatement: resources, interactions, search parameters and operations it supports.",
		spec: `${FHIR_HTTP}#capabilities`,
		docs: "api/rest-api/other/capability-statement",
	},
};

/** What the common path parameters stand for. */
export const PATH_PARAMS: Record<string, string> = {
	"resource/type": "Resource type, e.g. Patient.",
	"resource-type": "Resource type.",
	"resource/id": "Resource id.",
	"resource/vid": "Version id, the meta.versionId of the version.",
	"resource/compartment-type":
		"Type of the resources to search in the compartment, e.g. Observation.",
	"organization/id":
		"Id of the Organization whose data the request works with.",
};

export const WILDCARD_PARAM_DOC = "The rest of the path; may contain slashes.";
