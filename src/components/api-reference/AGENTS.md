# api-reference/

The API reference: documentation of the operations this Aidbox serves. A list
at `/api` and a page per operation at `/api/$operationId`. Routes:
`src/routes/api.tsx` (layout and breadcrumb), `api.index.tsx`,
`api.$operationId.tsx`.

## Data

- **Routing table** — `GET /$routes`, shared with the REST Console through
  `useRoutes()` (`../rest/url-autocomplete`). Every route of Aidbox, its
  modules and Apps; a node with a `request` (`[method, ...segments]`) is a
  route, a segment is a string or `{name, const?}`.
- **FHIR OperationDefinitions** — summaries of all of them
  (`/fhir/OperationDefinition?_elements=id,...`; Aidbox drops `id` unless
  `_elements` lists it), the full definition of the shown one.
- **`catalog.ts`** — what the routing table lacks: sections, the FHIR RESTful
  interactions (title, summary, specification link), path parameter docs,
  pages of the Aidbox documentation.

## Files

| File | Description |
|------|-------------|
| `list.tsx` | `ApiReferenceList`: search box with `#tag` chips, rows, URL search groups, keyboard; search params `q`, `tags` |
| `operation-doc.tsx` | `ApiOperationPage`: tags and reference buttons, the request line as the heading, the name, the sections Description, Purpose, Request, Response, Comment |
| `request-builder.tsx` | `useRequestTemplate`: the request with `{name}` for each parameter and a body to start from; `RequestLine`: method, path, Copy URL, the REST console link |
| `parameters.tsx` | Path parameters and OperationDefinition parameters as documentation rows: type, cardinality, documentation, binding, profile |
| `request.ts` | `fillPath`, `fillQuery`, `requiredQueryParams`, `bodyTemplate` |
| `model.ts` | Routes to operations: variants merged, endpoints, sections and tags, FHIR operation refs; text and URL search |
| `catalog.ts` | Sections and their rules, `UNTAGGED_MODULES`, `INTERACTIONS`, `PATH_PARAMS`, `AIDBOX_DOCS` |
| `api.ts` | Queries: `useApiReference`, `useOperationDefinitions`, `useOperationDefinition`; `matchDefinitions`, `definitionTitle`, `commonTitle`, `fhirTitleResolver`, `extensionValues` |
| `parts.tsx` | `MethodLabel`, `MethodBadge`, `PathText`, `Section`, `Mono`, `CopyButton` |
| `markdown.tsx` | Compact Markdown for FHIR descriptions; relative links resolve against `MarkdownLinkBase` |

## Key Patterns

- **Operations** — routes that differ only in the prefix (`/fhir`, the Aidbox
  format at the root and `/aidbox`, `/Organization/{organization/id}/...`)
  and in parameter names merge into one operation with variants. Its key is
  the id of the primary route; `/api/$operationId` takes the id of any of its
  routes.
- **Endpoints** — the variants the page shows. When an operation has a FHIR
  route, its Aidbox-format routes are left out: the page doesn't present the
  Aidbox format as a separate API. The page shows the endpoint whose route id
  it was opened with: a list row found by `org` opens the Organization-scoped
  one.
- **Operation page** — above the request line, the tags and Public; on their
  right, buttons of the regular size: Aidbox docs, FHIR spec (both open a
  new tab) and OperationDefinition. Links to read further are buttons, not
  tags. The tags are inset as text; the buttons end at the request line's
  right edge (`TEXT_INSET_LEFT`). The request line is the heading (`h1`):
  the method and the path as the list shows them, parameters dimmed, not
  editable. The REST
  console icon is a link to `/rest`; a click, also with Cmd, Ctrl or the
  middle button, first adds the request with a body to start from as a
  console tab, which a new browser tab reads from localStorage too. The page
  has no cURL example. It tells what the operation does and how to call it,
  not how Aidbox implements it: no handler or route id. The module is a tag.
- **Sections** — under the heading, the route's summary or else the
  definition's title, as the list row shows it. Then the OperationDefinition,
  every text under its own heading, named after its element: Description,
  Purpose, Request, Response, Comment. Comment follows Response, as in the
  specification: notes on how to use the operation and what it returns. The
  definition's own data (canonical URL, version, status, publisher) isn't
  shown: the OperationDefinition button opens the resource.
- **Request** — Path parameters, then the input parameters as Query
  parameters (GET) or Body, then Parameter combinations (`overload`). A row
  shows the type as FHIR writes it (`Reference(Patient)`, `string (token)`,
  the allowed types of an Element), the binding and the profile. R5 scopes
  parameters to levels: the page drops those that don't apply at the
  endpoint's, e.g. `$expand`'s `url` at the instance level. "Path
  parameters", not "Path": a bare "Path" reads as the operation's path. The
  section isn't called Parameters: that's the FHIR resource the body is,
  which the notes name in monospace with a link to its page in the
  specification.
- **Response** — a single `return` parameter of one resource is the body
  itself, as FHIR returns it: the note names its type and its documentation
  follows, without a row. Whether a type is a resource comes from
  `/$resource-types`: `return` of `$meta` is a Meta, a data type, so it comes
  in a Parameters resource like any other outputs, as rows.
- **Links in definitions** — HL7 writes relative links
  (`operationoutcome.html`): they resolve against the release of the
  specification a core definition belongs to, by its version, or against the
  IG's canonical base.
- **Descriptions** — an operation's summary is the interaction's from
  `INTERACTIONS` (keyed by `${method} ${corePath}` with the routing table's
  parameter names), else a route's `description` (or `desc`): the
  `:description` of the operation's definition in Aidbox. A route without one
  shows only its path; describe it in Aidbox, not here.
- **Aidbox documentation** — a route's `docsUrl`: the `:docsUrl` of the
  operation's definition in Aidbox, the page or section about it. The page
  takes the shown route's, so an Organization-scoped route links the
  Organization-based API; else the operation's, FHIR route first. Without
  one, the interaction's page (`INTERACTIONS[].docs`), else the section's
  (`SECTIONS[].docs`), under `AIDBOX_DOCS`: an older Aidbox has no
  `docsUrl`. Only `http(s)` URLs: an Operation resource or an App defines its
  own routes. The catalog has no page for Cloud storage, System, Other and
  Compartment search: a route there without `docsUrl` gets no button. Link a
  new operation in Aidbox, not here.
- **Parameter names** — `paramLabel()` shows `resource/type` as
  `resource-type`: in paths, the Path parameters, the copied URL template and
  the REST Console tab. Logic and `PATH_PARAMS` keep the routing
  table's names.
- **Tags** — section ids (`#rest`, `#terminology`, ...), the route's module
  (`Operation.module`: `#sdc2`, `#multitenancy`) and `#public`; a method
  (`#delete`) filters too. The module belongs to a route, not to the
  operation: the FHIR read comes from `fhir-fhir-schema`, its
  Organization-scoped route from `multitenancy`. A row and the page show the
  module of the route they show; a module tag picks, of the operation's
  endpoints, one from that module. `UNTAGGED_MODULES` have no tag:
  `fhir-fhir-schema` serves the FHIR REST API and would only repeat `#rest`.
  Sections and modules share the tag names: `#auth` and `#multitenancy` are
  both. Chips come from `../tag-search.tsx`.
- **Text search** — every word must occur in the operation's routes, titles
  or summary; a row shows the endpoint whose path or id has the most of them,
  so `org` lists Organization-scoped paths.
- **URL search** — a query that starts with `/` or `http(s)://`, optionally
  after a method, lists the routes that serve the URL ("Serves") or begin
  with it ("Paths under"). Like the router, literal segments win over
  parameters from the left, and a `$name` segment only matches a literal.
- **FHIR operations** — a path ending in `$code` is matched with
  OperationDefinitions by code, level (system, type, instance) and resource
  type; a path that takes any type matches generic definitions, or the
  type-specific ones when they cover several types ("Defined for" switch).
  R4 core keeps the human name in `name`, IGs in `title`.
- **Typography** — the kit's `typo-*` classes sit outside Tailwind's layers
  and win over `leading-*` and `text-*`: align `MethodLabel` with
  `items-baseline`; `MethodBadge` centers it in a fixed-height box. Other monospace text uses
  `font-(family-name:--font-family-mono)`, the font of `typo-code`.
- **REST Console** — the request line's link calls `addRestConsoleTab()`
  (`../rest/open-in-rest-console.ts`) and goes to `/rest`.
