# graphql/

The GraphQL page at `/graphql`: queries to Aidbox's `POST /$graphql`. The route file is `src/routes/graphql.tsx`; WebMCP tools are in `src/webmcp/graphql-console.ts`.

## Files

| File | Description |
|------|-------------|
| `page.tsx` | `GraphqlConsolePage`: layout, request tabs, full screen, per-tab run/stop, prettify, merge fragments, WebMCP actions |
| `active-tabs.tsx` | Query tabs: the `GraphqlTab` model, tab titles, open/select/close helpers and the browser-style tab bar |
| `editor.ts` | CodeMirror extensions for the query editor (language, completion, lint, hover), `operationToRun`, `parseWithoutComments`, `prettifyQuery` |
| `schema.ts` | `useGraphqlSchema` (introspection via TanStack Query), schema search and SDL descriptions for WebMCP |
| `request.ts` | `postGraphql`, `requestHeaders`, `graphqlErrors`, `parseVariables` |
| `merge-fragments.ts` | `mergeFragments`: the query with its named fragments inlined |
| `variables.ts` | Rows of the variables form: the object to send, JSON for history and WebMCP, names defined in the query |
| `response-pane.tsx` | Response header (Body, Headers and Raw tabs, GraphQL errors, status, time, copy, split, full screen) and the read-only viewer |
| `fullscreen-toggle.tsx` | The REST console's full screen button, for the request and the response |
| `left-menu.tsx` | Docs and History tabs (History laid out like the SQL console's), the panel toggle |
| `docs-explorer.tsx` | Schema docs styled like the SQL console's Structure tab: a root list of query fields and types, pages for a type or a field; navigation is a stack owned by the page |
| `history.ts` | `useGraphqlHistory`: run queries in localStorage, newest first, at most 100 |

## Decisions

- The query editor is the kit `CodeEditor` with `mode="sql"` and `graphqlEditorExtensions`. The kit has no GraphQL mode, and its default JSON mode lints every document as JSON. `sql` adds only its language and highlighting; `Prec.highest` makes GraphQL the language, and completion uses an `override` so the language data isn't registered twice.
- Completion, lint and hover come from `graphql-language-service`; the Lezer grammar, the schema state field and `updateSchema` come from `cm6-graphql`. Completion `type` values pick the kit's icons, and fields that return resources get `"type"` so the kit lists data fields before Aidbox's reverse references (`*_as_*`).
- Aidbox ignores `operationName` and rejects documents with several operations. `operationToRun` sends the chosen operation with the fragments it uses and blanks out the rest, keeping line breaks so error locations match the editor.
- Requests go through `client.authProvider.fetch` rather than `client.rawRequest` so STOP can abort them. GraphQL errors arrive with HTTP 200 in `errors`.
- The layout follows the REST console: the left menu toggle and query tabs on top, then the request header — `Request:` with the Query, Variables and Headers tabs, and RUN/STOP, the schema refetch button (it spins while the schema loads; "Schema unavailable" shows before RUN on an error), the merge and format buttons (on Query) and REST's full screen toggle on the right — and the response below: `Response:` with REST's Body, Headers and Raw tabs, the split toggle to put it on the right and its own full screen toggle. Full screen covers the console as in REST, with RUN still at hand; Esc leaves it unless the editor has used the key, to close completion.
- Variables are a name–value form, the REST console's `HeadersEditor`, because Aidbox's arguments are strings, lists of strings and integers: the schema has no input objects. Values go as strings, and Aidbox reads "5" as an integer. A repeated name makes a list, for the `*_list` arguments, whose values combine with AND like a repeated search parameter. The name field offers the names defined as `$name:` in the query. Tabs keep the rows; history and WebMCP use the JSON object.
- Headers are the same form. They go on top of the JSON `Content-Type` and `Accept`, and a row replaces a header of the same name in any case. With `Authorization`, the auth provider leaves the session cookie out, so the query runs as that client. Headers stay in the tab, not in history, so tokens don't pile up there; the schema is always fetched with the defaults.
- The query editor stays mounted on the Variables and Headers tabs (`forceMount`, hidden): it is uncontrolled, and remounting it would lose the undo history and the cursor.
- Cmd/Ctrl+Enter runs from anywhere on the page, as in the REST console. The query editor and the name suggestions handle Enter themselves, so the page skips events they have handled.
- Tabs (query, variables, headers and the request and response tabs shown) persist in localStorage under `graphql-console-tabs` with `sync: false`, because the editors are uncontrolled and remount per tab (`key`). `deserializeTabs` turns variables stored as JSON text by earlier builds into rows, adds headers to tabs from builds without them and drops the old variables panel flag. Runs, responses and error lines live in memory per tab, like the SQL console's results. A history entry selects the tab with the same text or opens a new one.
- The introspection response is about 12 MB with the default packages. The schema is fetched on each visit to the page (`refetchOnMount: "always"`) and with the refetch button in the request header, for packages loaded while the page is open; the schema from the last fetch serves completion and docs until the new one arrives.
- History follows the SQL console's History tab: a search box whose arrow keys and Enter pick an entry (`useListArrowNav`), entries grouped by day with their time, and the formatted query in a hover preview. The search takes focus when the history is shown, but not when the page opens on it, so the query editor keeps the focus. The flag lives in the left menu, because the tabs unmount the list.
- History stays in localStorage: Aidbox's `ui_history.type` allows only `http` and `sql`. As in the SQL console, entries can't be removed; past 100 entries the oldest drop off.
- Docs follow the SQL console's Structure tab: collapsed groups with a search box at the root, detail pages with gray section headers. The root groups start collapsed so the types group isn't buried under the 684 query fields, and the root list renders 200 rows at a time. Type pages list Aidbox's reverse references (`*_as_*`, with search parameters) apart from the resource's own elements. A field row opens the field's page when it has arguments, otherwise its type.
- "Merge fragments into query" works like GraphiQL's: the fragment definitions go, a spread becomes the fragment's fields where the fragment is on the type it is spread in, else an inline fragment, and fields asked twice merge their selections. The parent types come from the schema; without it every spread stays an inline fragment. It refuses unknown and cyclic fragments, and the button is disabled while the text has no `fragment` definition.
- Prettify and merge refuse documents with comments (`parseWithoutComments`), because `graphql`'s printer drops them.
