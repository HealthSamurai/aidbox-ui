# graphql/

The GraphQL page at `/graphql`: queries to Aidbox's `POST /$graphql`. The route file is `src/routes/graphql.tsx`; WebMCP tools are in `src/webmcp/graphql-console.ts`.

## Files

| File | Description |
|------|-------------|
| `page.tsx` | `GraphqlConsolePage`: layout, per-tab run/stop, prettify, WebMCP actions |
| `active-tabs.tsx` | Query tabs: the `GraphqlTab` model, tab titles, open/select/close helpers and the browser-style tab bar |
| `editor.ts` | CodeMirror extensions for the query editor (language, completion, lint, hover), `operationToRun`, `prettifyQuery` |
| `schema.ts` | `useGraphqlSchema` (introspection via TanStack Query), schema search and SDL descriptions for WebMCP |
| `request.ts` | `postGraphql`, `graphqlErrors`, `parseVariables` |
| `response-pane.tsx` | Response header (GraphQL errors, status, time, copy) and the read-only JSON viewer |
| `left-menu.tsx` | Docs and History tabs, the panel toggle |
| `docs-explorer.tsx` | Schema docs styled like the SQL console's Structure tab: a root list of query fields and types, pages for a type or a field; navigation is a stack owned by the page |
| `history.ts` | `useGraphqlHistory`: run queries in localStorage, newest first, at most 100 |

## Decisions

- The query editor is the kit `CodeEditor` with `mode="sql"` and `graphqlEditorExtensions`. The kit has no GraphQL mode, and its default JSON mode lints every document as JSON. `sql` adds only its language and highlighting; `Prec.highest` makes GraphQL the language, and completion uses an `override` so the language data isn't registered twice.
- Completion, lint and hover come from `graphql-language-service`; the Lezer grammar, the schema state field and `updateSchema` come from `cm6-graphql`. Completion `type` values pick the kit's icons, and fields that return resources get `"type"` so the kit lists data fields before Aidbox's reverse references (`*_as_*`).
- Aidbox ignores `operationName` and rejects documents with several operations. `operationToRun` sends the chosen operation with the fragments it uses and blanks out the rest, keeping line breaks so error locations match the editor.
- Requests go through `client.authProvider.fetch` rather than `client.rawRequest` so STOP can abort them. GraphQL errors arrive with HTTP 200 in `errors`.
- The layout follows the SQL and REST consoles: the left menu toggle and query tabs on top, the toolbar (prettify, RUN/STOP, Query/Variables) over the editor, the response below, with REST's split toggle to put it on the right.
- Variables are a tab next to the query, like the REST console's Params/Headers/Body: most console queries put values inline, so a variables panel would stay empty. Both editors stay mounted and one is hidden, so switching keeps the cursor (RUN picks the operation under it), undo history and schema state. A dot on the tab shows that variables are set.
- Tabs (query and variables) persist in localStorage under `graphql-console-tabs` with `sync: false`, because the editors are uncontrolled and remount per tab (`key`). Runs, responses and error lines live in memory per tab, like the SQL console's results. A history entry selects the tab with the same text or opens a new one.
- The introspection response is about 12 MB with the default packages. The schema is fetched on each visit to the page (`refetchOnMount: "always"`); the schema from the last visit serves completion and docs until the new one arrives. There is no reload button.
- History stays in localStorage: Aidbox's `ui_history.type` allows only `http` and `sql`. Entries are removed one at a time; there is no "clear history" button.
- Docs follow the SQL console's Structure tab: collapsed groups with a search box at the root, detail pages with gray section headers. The root groups start collapsed so the types group isn't buried under the 684 query fields, and the root list renders 200 rows at a time. Type pages list Aidbox's reverse references (`*_as_*`, with search parameters) apart from the resource's own elements. A field row opens the field's page when it has arguments, otherwise its type.
- Prettify refuses documents with comments, because `graphql`'s printer drops them.
