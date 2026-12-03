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
  interactions (title, summary, specification link), path parameter docs.

## Files

| File | Description |
|------|-------------|
| `list.tsx` | `ApiReferenceList`: search box with `#tag` chips, rows, URL search groups, keyboard; search params `q`, `tags` |
| `operation-doc.tsx` | `ApiOperationPage`: the request line as the heading, description, links, parameters, response |
| `request-builder.tsx` | `useRequestTemplate`: the request with `{name}` for each parameter and a body to start from; `RequestLine`: method, path, Copy URL, the REST console link |
| `parameters.tsx` | Path parameters and OperationDefinition parameters as documentation rows |
| `request.ts` | `fillPath`, `fillQuery`, `requiredQueryParams`, `bodyTemplate` |
| `model.ts` | Routes to operations: variants merged, endpoints, sections and tags, FHIR operation refs; text and URL search |
| `catalog.ts` | Sections and their rules, `INTERACTIONS`, `PATH_PARAMS` |
| `api.ts` | Queries: `useApiReference`, `useOperationDefinitions`, `useOperationDefinition`; `matchDefinitions`, `definitionTitle`, `commonTitle`, `fhirTitleResolver` |
| `parts.tsx` | `MethodLabel`, `MethodBadge`, `PathText`, `Section`, `CopyButton` |
| `markdown.tsx` | Compact Markdown for FHIR descriptions |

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
- **Operation page** — the request line is the heading (`h1`): the method and
  the path as the list shows them, parameters dimmed, not editable. The REST
  console icon is a link to `/rest`; a click, also with Cmd, Ctrl or the
  middle button, first adds the request with a body to start from as a
  console tab, which a new browser tab reads from localStorage too. The page
  has no cURL example. It tells what the operation does and how to call it,
  not how Aidbox implements it: no handler, module or route id.
- **Descriptions** — an operation's summary is the interaction's from
  `INTERACTIONS` (keyed by `${method} ${corePath}` with the routing table's
  parameter names), else a route's `description` (or `desc`): the
  `:description` of the operation's definition in Aidbox. A route without one
  shows only its path; describe it in Aidbox, not here.
- **Parameter names** — `paramLabel()` shows `resource/type` as
  `resource-type`: in paths, the Path parameters, the copied URL template and
  the REST Console tab. Logic and `PATH_PARAMS` keep the routing
  table's names.
- **Tags** — section ids (`#rest`, `#terminology`, ...) and `#public`; a
  method (`#delete`) filters too. Chips come from `../tag-search.tsx`.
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
