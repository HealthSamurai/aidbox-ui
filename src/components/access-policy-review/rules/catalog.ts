import { settingFlag } from "./rule-input.ts";
import type { Finding, ReviewContext } from "./types.ts";

interface DocLink {
	label: string;
	url: string;
}

export interface FindingText {
	title: string;
	/** One line: what is wrong. */
	summary: string;
	why: string;
	fix: string;
	docs: DocLink[];
}

const DOCS = "https://www.health-samurai.io/docs/aidbox";

const BEST_PRACTICES: DocLink = {
	label: "AccessPolicy best practices",
	url: `${DOCS}/tutorials/security-access-control-tutorials/accesspolicy-best-practices`,
};
const ACCESS_POLICIES: DocLink = {
	label: "Access policies",
	url: `${DOCS}/access-control/authorization/access-policies`,
};
const MATCHO: DocLink = {
	label: "Matcho DSL reference",
	url: `${DOCS}/reference/matcho-dsl-reference`,
};
const RBAC: DocLink = {
	label: "Flexible RBAC",
	url: `${DOCS}/tutorials/security-access-control-tutorials/rbac/flexible-rbac-built-in-to-aidbox`,
};
const INCLUDES: DocLink = {
	label: "Include and revinclude",
	url: `${DOCS}/api/rest-api/fhir-search/include-and-revinclude#authorize-inline-requests-mode`,
};
const CONDITIONAL_CREATE: DocLink = {
	label: "Conditional create",
	url: `${DOCS}/api/rest-api/crud/create#conditional-create`,
};
const CHAINING: DocLink = {
	label: "Chained parameters",
	url: `${DOCS}/api/rest-api/fhir-search/chaining`,
};
const SETTINGS: DocLink = {
	label: "Settings reference",
	url: `${DOCS}/reference/all-settings`,
};

const SURFACE_TEXT: Record<string, string> = {
	admin: "call administrative endpoints",
	"security-write":
		"change access policies, clients and other security resources",
	"data-write": "change patient data",
	"security-read": "read access policies and clients",
	"data-read": "read patient data",
};

/** AP019: what a regex accepts, by the anchors it lacks. */
const VALUE_EFFECT: Record<string, string> = {
	both: "matches anywhere in the value",
	start: "matches any value that ends this way",
	end: "matches any value that starts this way",
};

/** Texts with `{name}` placeholders that are filled from the details of a finding. */
const TEXTS: Record<string, FindingText> = {
	AP001: {
		title: "Policy allows everything to everyone",
		summary: "Every request is allowed, including anonymous ones.",
		why: "This policy has no link and no role, so Aidbox checks it for every request. It always evaluates to true. Policies are combined with OR, so this one policy opens all data and all administrative endpoints to anyone who can reach the server, no matter how careful the other policies are.",
		fix: "Link the policy to the User or Client that needs full access, or delete it.",
		docs: [BEST_PRACTICES],
	},
	AP002: {
		title: "Operation is open to everyone",
		summary: "Open to everyone, including anonymous requests: {ids}.",
		why: "A policy linked to an Operation applies to every request that hits this operation, whoever sends it. This policy has no other condition, so the listed operations are public.",
		fix: 'If an operation must not be public, link the policy to a User or Client and check the operation inside the policy: matcho: {operation: {id: "FhirRead"}}.',
		docs: [BEST_PRACTICES],
	},
	AP003: {
		title: "Operation and subject links are mixed",
		summary:
			"Links are combined with OR: the policy applies to {subjects} on any request and to everyone on {operations}.",
		why: 'It looks like "this client, this operation", but Aidbox reads it as "this client on any request, or anybody on this operation". The condition of the policy is the only thing that protects the operation from anonymous requests.',
		fix: 'Keep only the User or Client in link and move the operation into the condition: matcho: {operation: {id: "FhirRead"}}.',
		docs: [BEST_PRACTICES],
	},
	AP004: {
		title: "Anonymous request passes",
		summary: "An anonymous request can {surface}.",
		why: "Aidbox evaluated this policy on simulated requests without a user or a client, and it granted access. Anyone who can reach the server can send the same requests.",
		fix: "Require an authenticated user or client in the condition, narrow uri and request-method, or link the policy to a User or Client.",
		docs: [BEST_PRACTICES],
	},
	AP005: {
		title: "Any authenticated caller passes",
		summary: "{subject} can {surface}.",
		why: "The policy only checks that a user, a client or a token is present. It does not check who they are. Every account, including a patient portal user or a third-party app, gets this access. Checked with an empty test user. Policies that require common attributes may also be too broad.",
		fix: "Check a role or an attribute of the user, or use roleName and Role resources.",
		docs: [RBAC],
	},
	AP006: {
		title: "Hidden superuser",
		summary:
			"{subject} can change security resources or run SQL, which means full access.",
		why: "Whoever can write AccessPolicy, Client, User, Role or TokenIntrospector resources, or call SQL and RPC endpoints, can grant themselves any permission. The policy looks narrower than allow, but in practice it is not.",
		fix: "Exclude security resources and administrative endpoints from the pattern. If full access is intended, say it with engine: allow.",
		docs: [BEST_PRACTICES],
	},
	AP007: {
		title: "Path comparison without present?",
		summary: "{value} is compared without checking that it exists.",
		why: "When both sides are missing, the comparison passes. A caller who lacks the attribute omits the other field and the check is satisfied. With a user or client path on the right side this includes a request without any user or client.",
		fix: "Add present? for the path after the dot: {presentPattern}.",
		docs: [BEST_PRACTICES],
	},
	AP008: {
		title: "$not on the caller",
		summary: "$not on {root} also matches requests that have no {root} at all.",
		why: "The condition says who is not allowed. Everyone else passes, including a request without any user or client. Documentation calls this pattern too permissive.",
		fix: "List the allowed values with $enum instead of excluding the forbidden ones.",
		docs: [MATCHO],
	},
	AP009: {
		title: "JSON Schema without required",
		summary: "The schema checks {path} but does not require it.",
		why: "JSON Schema applies properties only when the property exists. Aidbox also removes empty values from the request before the check. A request without a user passes every condition written for the user.",
		fix: "Add required on every level of the path, or rewrite the policy with the Matcho engine.",
		docs: [ACCESS_POLICIES],
	},
	AP010: {
		title: "Keys next to $one-of",
		summary: "Keys next to $one-of are ignored: {keys}.",
		why: "Matcho evaluates only $one-of and silently drops the sibling keys. The policy is wider than it reads: here {keys} is not checked at all.",
		fix: "Repeat the sibling keys inside every $one-of option.",
		docs: [MATCHO],
	},
	AP011: {
		title: "URI regex without anchors",
		summary: "Regex {pattern} {anchorEffect}.",
		why: "Matcho searches for the regex inside the URI. Without ^ the pattern also matches other API prefixes{aidboxFormat}. Without $ it also matches sub-paths such as /_history. A pattern that ends with .* right after a name also matches longer names: /Organization.* matches /OrganizationAffiliation.",
		fix: "Anchor the pattern: #^/fhir/Patient/[A-Za-z0-9.-]+$. Do not write an id as [^/]+, which also matches operations such as /fhir/Patient/$export. With alternatives, anchor the whole group: #^(/fhir/Patient|/fhir/Observation)$. Use a plain string when a regex is not needed.",
		docs: [BEST_PRACTICES],
	},
	AP012: {
		title: "HTTP method is not restricted",
		summary: "The policy does not restrict the HTTP method.",
		why: "The same URI serves reading and writing. A policy written for a list of resources also allows POST on it, and with a regex it also allows PUT and DELETE.",
		fix: "Add request-method, for example get or {$enum: [get, post]}.",
		docs: [BEST_PRACTICES],
	},
	AP013: {
		title: "Search with _include and _revinclude",
		summary: "{searchGap}",
		why: "A policy checks only the fields it names. Search on one resource type with _revinclude returns resources of other types, and Aidbox is configured not to authorize them separately (fhir.search.authorize-inline-requests is off). Matcho compares parameter names literally: _revinclude: nil? does not refuse _revinclude:iterate. POST _search sends the parameters in the request body: a policy sees them in body, not in params.",
		fix: "Turn on fhir.search.authorize-inline-requests. Or refuse every form in the policy: nil? for _include and _revinclude, for each of them with :iterate, :recurse and :logical, and for _with and _assoc. Allow only GET on the search URI, or repeat the list under body. An SQL policy can check the parameter names with one regular expression.",
		docs: [BEST_PRACTICES, INCLUDES],
	},
	AP014: {
		title: "GraphQL without access control",
		summary:
			"GraphQL access gives {subject} read access to every resource type.",
		why: "GraphQL access control is disabled in this Aidbox (module.graphql.access-control). Access policies are checked only for the /$graphql endpoint itself, and the queries inside are not authorized.",
		fix: "Enable GraphQL access control in settings, or give GraphQL access only to trusted clients.",
		docs: [SETTINGS],
	},
	AP015: {
		title: "Dead reference",
		summary: "{missing}",
		why: "The policy applies to nobody. It may be a leftover, or a typo in the id that leaves the intended user without access. With full access behind it, it is also a standing grant: whoever registers a user or a client under this id gets that access.",
		fix: "Fix the reference or delete the policy.",
		docs: [ACCESS_POLICIES],
	},
	AP016: {
		title: "Policy never grants access",
		summary: "The policy cannot be evaluated and never grants access.",
		why: 'Aidbox fails to evaluate this policy and treats it as "not allowed". Whatever access it was written for does not work.',
		fix: "Check the engine and its required field. In a complex policy use either and or or on one level and nest the other one.",
		docs: [ACCESS_POLICIES],
	},
	AP017: {
		title: "Raw parameter in SQL",
		summary: "A value from the request is inserted into SQL as an identifier.",
		why: "{{!path}} is not escaped as a value. The caller chooses the table or column the query reads, including tables the policy author did not have in mind.",
		fix: "Use {{path}} for values. For table names, compare the parameter with a fixed list before using it.",
		docs: [ACCESS_POLICIES],
	},
	AP018: {
		title: "Full access for matching callers",
		summary:
			"The condition names no URI, operation or resource type, so it applies to every endpoint.{scopeNote}",
		why: "A policy checks only the fields it names. This one names no uri, operation or resource type, so any request from a matching caller passes: reading and changing all data, access policies and clients, and running SQL.",
		fix: "Add uri and request-method, or operation, to say what is allowed. If full access is intended, give it with engine: allow and a link or roleName, so that it is visible as full access.",
		docs: [BEST_PRACTICES],
	},
	AP019: {
		title: "Regex on the caller without anchors",
		summary: "Regex {pattern} on {field} {valueEffect}.",
		why: "Matcho searches for the regex inside the value. Without ^ and $ a longer value also passes: #@example.org accepts name@example.org.attacker.net, and #admin accepts not-admin. Whoever can choose their email, name or a token claim can pick a value that contains the pattern.",
		fix: "Anchor the pattern on both sides, for example #^[^@]+@example\\.org$, or compare with a plain string or $enum.",
		docs: [MATCHO],
	},
	AP020: {
		title: "Check on the raw query string",
		summary: "The policy matches the raw query string.",
		why: "query-string holds the query as the client sent it, and Aidbox decodes parameter names after the policy check. A percent-encoded name such as _rev%69nclude does not match a _revinclude pattern, so the check can be bypassed.",
		fix: 'Check the parsed parameters in params instead. To refuse a parameter, use nil?: params: {_revinclude: "nil?"}.',
		docs: [BEST_PRACTICES],
	},
	AP021: {
		title: "RPC methods are open to everyone",
		summary: "Anonymous requests can call RPC methods: {methods}.{rpcNote}",
		why: "This policy has no link to a User or Client and no role, so Aidbox checks it for every caller. It lets them call the listed methods through POST /rpc.",
		fix: "Link the policy to the User or Client that needs these methods.",
		docs: [ACCESS_POLICIES],
	},
	AP022: {
		title: "Condition on a request header",
		summary: "The policy relies on request headers: {headers}.",
		why: "Request headers are set by the caller. Anyone who knows the expected value can send it, and the value is visible to everyone who can read this policy. If a proxy sets the header, the check holds only while Aidbox cannot be reached around the proxy.",
		fix: "Identify the caller with a Client or User and link the policy to it. Keep a header check only as an addition to that.",
		docs: [ACCESS_POLICIES],
	},
	AP023: {
		title: "Condition never matches",
		summary: "{deadEffect}: {reason}.",
		why: "Matcho compares the pattern with the request literally. An operator without $, an unknown operator or an unknown request field is read as the name of a field that the request does not have, and a regex without the leading # is compared as plain text. Aidbox reports no error: the policy is saved and silently denies the access it was written for.",
		fix: "Correct the spelling. Operators start with $: $contains, $enum, $one-of, $every, $not. A regex starts with #. The request fields are uri, request-method, params, body, resource, user, client, jwt, operation and headers.",
		docs: [MATCHO],
	},
	AP024: {
		title: "Access to security resources, administration or export",
		summary: "{controlAccess}",
		why: "Whoever can change AccessPolicy, Client, User, Role or Session resources, or call SQL, RPC and import endpoints, can grant themselves any permission. Aidbox keeps the secrets of Client, User and Session as hashes, but IdentityProvider, TokenIntrospector, AwsAccount, GcpServiceAccount, AzureAccount and AuthConfig return theirs as plain text: whoever reads them can sign tokens or use the external account outside Aidbox. A broad pattern such as #^/fhir/.* includes these resources even when the policy was written for clinical data. This finding comes from the patterns of the policy, so it also covers resource ids and types that the simulated requests do not try.",
		fix: "Name the resource types the caller needs instead of a broad pattern. Write an id as [A-Za-z0-9.-]+, because [^/]+ also matches operations such as $export. Or exclude security resources and administrative endpoints. If the caller is meant to have this access, mark the finding as intended.",
		docs: [BEST_PRACTICES],
	},
	AP025: {
		title: "SQL policy does not check the request",
		summary: "The query checks who the caller is but not what is requested.",
		why: "The query does not use the URI, the method, the operation or the resource type of the request. Whoever passes it is allowed every request: reading and changing all data, access policies and clients, and running SQL.",
		fix: "Add conditions on {{uri}} and {{request-method}}, or on {{operation.id}} and {{params.resource/type}}. Or combine the query with a Matcho pattern in a complex policy.",
		docs: [ACCESS_POLICIES],
	},
	AP026: {
		title: "Link is not resolved",
		summary:
			"The link to {reference} is stored in a form that Aidbox does not resolve, so the policy applies to nobody.",
		why: "The policy was saved through the Aidbox format API with a FHIR style link, a reference string. Aidbox keeps such a link as written and matches no caller with it. The linked user or client gets no access from this policy, and nobody else does.",
		fix: "Save the policy again through /fhir/AccessPolicy, or write the link with id and resourceType.",
		docs: [ACCESS_POLICIES],
	},
	AP027: {
		title: "Update checks only the new content",
		summary:
			"An update is allowed by the content that the caller sends; the record that it replaces is not checked.",
		why: "In a PUT or PATCH request, body and resource hold what the caller sends. A caller can put the id of somebody else's record in the URL, send content that satisfies the condition, and replace that record. An entry of a transaction works the same way. A condition on the id inside the content does not help, because Aidbox takes the id from the URL.",
		fix: "Check the stored record as well: put the pattern and an SQL policy under and in a complex policy. For example: select not exists (select 1 from consent where id = {{params.resource/id}} and resource#>>'{patient,id}' is distinct from {{user.fhirUser.id}}). If callers only create records, allow only POST.",
		docs: [ACCESS_POLICIES, BEST_PRACTICES],
	},
	AP028: {
		title: "Policy is never applied",
		summary:
			"Aidbox does not apply a policy of type {type} that has no link and no role.",
		why: "For a policy without a link and a role, type says which requests it is for, and only rpc has an effect: it limits the policy to RPC calls. A policy of type {type} is saved without an error but never evaluated, so nobody gets the access it was written for.",
		fix: "Delete the policy, or remove type. Without type it applies to every caller that its conditions accept, so check first what they allow.",
		docs: [ACCESS_POLICIES],
	},
	AP029: {
		title: "Create returns a stored record",
		summary:
			"The create still accepts {createForms}, and Aidbox then returns the stored record that matches it.",
		why: "A create that carries a search condition is a conditional create. The condition comes in the If-None-Exist header, as search parameters in the address, or in ifNoneExist of a bundle entry. If exactly one stored record matches, Aidbox creates nothing and returns that record. The operation is still FhirCreate, so a caller who may only create can read the records of this type one by one. Aidbox checks the right to search here only from version 2612 on, and only with fhir.search.authorize-inline-requests turned on. Verified on Aidbox.",
		fix: "Refuse the condition in the pattern: headers: {if-none-exist: nil?} and query-string: nil?. The two lines also cover bundle entries, and a plain create still passes. If the caller needs a conditional create, let it search this type as well.",
		docs: [CONDITIONAL_CREATE, BEST_PRACTICES],
	},
	AP030: {
		title: "Search answers questions about other records",
		summary:
			"The search accepts chained parameters, so the caller can test what records of other types hold.",
		why: "A chained parameter filters by a linked record: _has:Observation:subject:code=… keeps the patients that have such an Observation, and subject:Patient.name=… works in the other direction. The caller sees only the type it may search, but the answer changes with the data of the other type, so a series of yes-or-no questions reveals it. _filter takes the same chains inside its value, and _list tests a List. Aidbox does not check the linked type against the policies, with fhir.search.authorize-inline-requests on or off. Matcho cannot refuse these parameters, because each name has a variable part, and a pattern on query-string is passed with a percent-encoded name. Verified on Aidbox.",
		fix: "Add an SQL condition that compares every parameter name with a pattern: select not exists (select 1 from jsonb_object_keys({{params}}::jsonb) as name where name ~* '^(_(include|revinclude|has|with|assoc|filter|list)(:|$)|[^.]+[.])'). It refuses reverse and forward chains, _filter, _list and the include forms, and keeps the Aidbox parameters that start with a dot. In a JSON Schema use propertyNames or patternProperties: additionalProperties skips the names that start with an underscore. Allow the search only through GET: POST _search sends its parameters in the body.",
		docs: [CHAINING, BEST_PRACTICES],
	},
};

/** AP024: what the policy gives access to. */
const CONTROL_ACCESS: Record<string, string> = {
	admin: "The policy opens administrative endpoints",
	write: "The policy allows changing resources that control access",
	plain:
		"The policy allows reading resources that return secrets as plain text",
	export: "The policy allows exporting the data of all patients",
	read: "The policy allows reading resources that hold access rules or hashes of secrets",
};

/** AP029: where a create can still carry a search condition. */
const CREATE_FORMS: Record<string, string> = {
	"header+query":
		"a search condition in the If-None-Exist header or in the address",
	header: "a search condition in the If-None-Exist header",
	query: "a search condition in the address",
};

/** AP011: what a URI regex accepts beyond what it reads. */
const ANCHOR_EFFECT: Record<string, string> = {
	start: "matches anywhere in the URI",
	end: "also matches longer URIs",
	prefix: "also matches longer names that start the same way",
};

/** AP015: what the dead reference of a finding points to. */
function missingText(details: Record<string, string>): string {
	if (details.roleName) return `No user has the role ${details.roleName}.`;
	return details.grant === "full"
		? `${details.reference} does not exist, and the policy gives full access to whoever is registered under this id.`
		: `${details.reference} does not exist.`;
}

/** AP013: what the search of the policy still accepts. */
function searchGap(details: Record<string, string>): string {
	if (details.gap === "post") {
		return "POST _search is allowed, and the parameters in its body are not refused.";
	}
	return details.gap === "some"
		? `Search still accepts ${details.accepted}.`
		: "Search is allowed with any parameters, including _include and _revinclude.";
}

/** AP024: what the policy opens. */
function controlAccess(details: Record<string, string>): string {
	const also = details.also ? ` It also opens ${details.also}.` : "";
	return `${CONTROL_ACCESS[details.access ?? ""]}: ${details.targets}.${also}`;
}

/** AP007: the pattern that requires a referenced path, `.a.b` gives `a: {b: "present?"}`. */
function presentPattern(reference = ""): string {
	const [root, ...rest] = reference.slice(1).split(".");
	const inner = rest.reduceRight(
		(value, key) => `{${key}: ${value}}`,
		'"present?"',
	);
	return `${root}: ${inner}`;
}

/** Placeholder values that are derived from the details and the settings. */
function derivedDetails(
	finding: Finding,
	settings: ReviewContext["settings"],
): Record<string, string> {
	const details = finding.details ?? {};
	return {
		...details,
		surface: SURFACE_TEXT[details.surface ?? ""] ?? "",
		searchGap: searchGap(details),
		presentPattern: presentPattern(details.value),
		anchorEffect: ANCHOR_EFFECT[details.anchor ?? ""] ?? "",
		valueEffect: VALUE_EFFECT[details.anchor ?? ""] ?? "",
		aidboxFormat:
			settingFlag(settings["fhir.aidbox-format-api.enabled"]) === false
				? ""
				: ", for example the Aidbox format API (/Patient)",
		missing: missingText(details),
		deadEffect:
			details.scope === "option"
				? "One option never matches"
				: "The policy never grants access",
		controlAccess: controlAccess(details),
		createForms: CREATE_FORMS[details.forms ?? ""] ?? "",
	};
}

function capitalize(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Texts of a finding for the user, with the placeholders filled in. */
export function findingText(
	finding: Finding,
	settings: ReviewContext["settings"],
): FindingText {
	const text = TEXTS[finding.ruleId];
	if (!text) throw new Error(`No texts for rule ${finding.ruleId}`);
	const values = derivedDetails(finding, settings);
	const fill = (template: string) =>
		template.replace(/(?<!\{)\{(\w+)\}/g, (match, name: string) =>
			name in values ? (values[name] ?? "") : match,
		);
	return {
		...text,
		summary: capitalize(fill(text.summary)),
		why: fill(text.why),
		fix: fill(text.fix),
	};
}
