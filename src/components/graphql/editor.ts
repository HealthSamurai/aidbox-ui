import {
	autocompletion,
	type Completion,
	type CompletionContext,
	type CompletionResult,
	snippet,
} from "@codemirror/autocomplete";
import { type Diagnostic, linter } from "@codemirror/lint";
import { Prec, type Text } from "@codemirror/state";
import { EditorView, hoverTooltip, keymap } from "@codemirror/view";
import {
	getSchema,
	graphqlLanguage,
	schemaStateField,
	stateExtensions,
} from "cm6-graphql";
import {
	type DefinitionNode,
	type DocumentNode,
	type FragmentDefinitionNode,
	type GraphQLSchema,
	getNamedType,
	Kind,
	type OperationDefinitionNode,
	parse,
	print,
	type Token,
	TokenKind,
	visit,
} from "graphql";
import {
	type CompletionItem,
	CompletionItemKind,
	getAutocompleteSuggestions,
	getDiagnostics,
	getHoverInformation,
	getTokenAtPosition,
	getTypeInfo,
	Position,
} from "graphql-language-service";
import { resourceTypeNames } from "./schema";

/** A place in the schema the docs panel can open: a type, or a field of a type. */
export type DocsTarget = { type: string; field?: string };

export type GraphqlEditorActions = {
	run: () => void;
	prettify: () => void;
	showDocs: (target: DocsTarget) => void;
};

function positionAt(doc: Text, offset: number): Position {
	const line = doc.lineAt(offset);
	return new Position(line.number - 1, offset - line.from);
}

function offsetAt(doc: Text, position: { line: number; character: number }) {
	if (position.line + 1 > doc.lines) return doc.length;
	const line = doc.line(position.line + 1);
	return Math.min(line.from + position.character, line.to);
}

// Keywords that only make sense in schema definitions, which `/$graphql` doesn't accept.
const SDL_KEYWORDS = new Set([
	"extend",
	"type",
	"interface",
	"union",
	"enum",
	"input",
	"scalar",
	"schema",
	"directive",
]);

function isSuggestedHere(item: CompletionItem, schema: GraphQLSchema) {
	if (item.kind !== CompletionItemKind.Function) return true;
	if (SDL_KEYWORDS.has(item.label)) return false;
	if (item.label === "mutation") return !!schema.getMutationType();
	if (item.label === "subscription") return !!schema.getSubscriptionType();
	return true;
}

// The kit editor picks a completion icon from `type` and `detail`, and lists
// "property" completions first. Fields returning resources get "type" so the
// reverse-reference fields Aidbox puts first (`*_as_*`) go after the data fields.
function completionType(
	item: CompletionItem,
	schema: GraphQLSchema,
): string | undefined {
	const namedType = item.type ? getNamedType(item.type) : undefined;
	switch (item.kind) {
		case CompletionItemKind.Field:
		case CompletionItemKind.Value:
			if (!namedType) return "type";
			return resourceTypeNames(schema).has(namedType.name)
				? "type"
				: "property";
		case CompletionItemKind.Variable:
			if (item.label.startsWith("$")) return "variable";
			if (item.label === "true" || item.label === "false") return "keyword";
			return item.insertText?.includes(":") ? "property" : "type";
		case CompletionItemKind.EnumMember:
			return "text";
		case CompletionItemKind.Function:
			return schema.getDirective(item.label) ? "function" : "keyword";
		case CompletionItemKind.Constructor:
			return "keyword";
		default:
			return undefined;
	}
}

// graphql-language-service writes snippets in LSP syntax ($1, ${1:default});
// CodeMirror snippets use ${} and ${default}.
function toCodeMirrorSnippet(text: string) {
	return text.replace(/\$\{\d+:([^}]*)\}/g, "$${$1}").replace(/\$\d+/g, "$${}");
}

// InsertTextFormat.Snippet in the Language Server Protocol.
const SNIPPET_FORMAT = 2;

function toCompletion(item: CompletionItem, schema: GraphQLSchema): Completion {
	const apply =
		item.insertText && item.insertTextFormat === SNIPPET_FORMAT
			? snippet(toCodeMirrorSnippet(item.insertText))
			: (item.insertText ?? item.label);
	const notes: string[] = item.documentation ? [item.documentation] : [];
	if (item.isDeprecated) {
		notes.push(
			item.deprecationReason
				? `Deprecated: ${item.deprecationReason}`
				: "Deprecated",
		);
	}
	const info = notes.join("\n\n");
	return {
		label: item.label,
		apply,
		detail: item.detail ?? item.labelDetails?.detail?.trim() ?? "",
		type: completionType(item, schema),
		...(info && { info }),
		...(item.isDeprecated && { boost: -1 }),
	};
}

function graphqlCompletion(
	context: CompletionContext,
): CompletionResult | null {
	const schema = getSchema(context.state);
	if (!schema) return null;
	const word = context.matchBefore(/\w*/);
	if (!word) return null;
	// Besides words, suggest right after "(" (arguments), "@" (directives) and
	// "$" (variables), like GraphiQL.
	const before = context.state.sliceDoc(word.from - 1, word.from);
	if (!context.explicit && word.from === word.to && !/[($@]/.test(before)) {
		return null;
	}
	const items = getAutocompleteSuggestions(
		schema,
		context.state.doc.toString(),
		positionAt(context.state.doc, context.pos),
	);
	const options = items
		.filter((item) => isSuggestedHere(item, schema))
		.map((item) => toCompletion(item, schema));
	if (options.length === 0) return null;
	return { from: word.from, options, validFor: /^\w*$/ };
}

const SEVERITIES: Diagnostic["severity"][] = ["error", "warning", "info"];

// Without a schema (still loading, or failed) this still reports syntax errors.
const graphqlLint = linter(
	(view) => {
		const doc = view.state.doc;
		const text = doc.toString();
		if (!text.trim()) return [];
		let results: ReturnType<typeof getDiagnostics>;
		try {
			results = getDiagnostics(text, getSchema(view.state) || undefined);
		} catch {
			return [];
		}
		return results.map((result) => ({
			from: offsetAt(doc, result.range.start),
			to: offsetAt(doc, result.range.end),
			severity: SEVERITIES[(result.severity ?? 1) - 1] ?? "error",
			message: result.message,
		}));
	},
	{
		delay: 300,
		needsRefresh: (update) =>
			update.startState.field(schemaStateField) !==
			update.state.field(schemaStateField),
	},
);

function docsTargetAt(
	schema: GraphQLSchema,
	text: string,
	position: Position,
): DocsTarget | undefined {
	const token = getTokenAtPosition(text, position);
	const info = getTypeInfo(schema, token.state);
	if (info.fieldDef && info.parentType) {
		return {
			type: getNamedType(info.parentType).name,
			field: info.fieldDef.name,
		};
	}
	if (info.type) return { type: getNamedType(info.type).name };
	return undefined;
}

function graphqlHover(actions: { current: GraphqlEditorActions }) {
	return hoverTooltip((view, pos) => {
		const schema = getSchema(view.state);
		if (!schema) return null;
		const word = view.state.wordAt(pos);
		if (!word) return null;
		const text = view.state.doc.toString();
		// The language service resolves a position to the token around it; a
		// position inside the word avoids landing on the token before it.
		const position = positionAt(
			view.state.doc,
			Math.min(word.from + 1, word.to),
		);
		const info = getHoverInformation(schema, text, position);
		if (typeof info !== "string" || !info) return null;
		const target = docsTargetAt(schema, text, position);
		return {
			pos: word.from,
			end: word.to,
			above: true,
			create: () => {
				const dom = document.createElement("div");
				dom.className = "flex flex-col gap-1 px-2 py-1.5 max-w-md";
				const signature = document.createElement("div");
				signature.className =
					"typo-code text-text-primary whitespace-pre-wrap break-words";
				signature.textContent = info;
				dom.append(signature);
				if (target) {
					const link = document.createElement("button");
					link.type = "button";
					link.className =
						"self-start typo-body-xs text-text-link hover:underline cursor-pointer";
					link.textContent = "Show in docs";
					link.addEventListener("click", () =>
						actions.current.showDocs(target),
					);
					dom.append(link);
				}
				return { dom };
			},
		};
	});
}

const tooltipTheme = EditorView.theme({
	".cm-tooltip.cm-tooltip-hover, .cm-tooltip.cm-tooltip-lint": {
		backgroundColor: "var(--color-bg-primary)",
		border: "1px solid var(--color-border-primary)",
		borderRadius: "var(--radius-md)",
		boxShadow: "0 4px 12px rgba(0, 0, 0, 0.1)",
		color: "var(--color-text-primary)",
	},
});

/** Run and prettify shortcuts of the query editor. */
function consoleKeymap(actions: { current: GraphqlEditorActions }) {
	return Prec.highest(
		keymap.of([
			{
				key: "Mod-Enter",
				run: () => {
					actions.current.run();
					return true;
				},
			},
			{
				key: "Mod-Shift-f",
				run: () => {
					actions.current.prettify();
					return true;
				},
			},
		]),
	);
}

/**
 * Extensions for the kit `CodeEditor` that turn it into a GraphQL editor.
 *
 * The kit editor has no GraphQL mode, so the editor runs with `mode="sql"`, the
 * one built-in mode that adds nothing but its language and syntax highlighting.
 * `Prec.highest` makes GraphQL the editor's language instead of SQL, and the
 * kit's highlight style colors GraphQL tokens too. The schema lives in the
 * editor state: pass it with `updateSchema` from cm6-graphql.
 */
export function graphqlEditorExtensions(actions: {
	current: GraphqlEditorActions;
}) {
	return [
		Prec.highest(graphqlLanguage),
		stateExtensions(),
		// An override rather than language data: the SQL host language would
		// register the GraphQL language data a second time.
		autocompletion({ override: [graphqlCompletion] }),
		graphqlLint,
		graphqlHover(actions),
		tooltipTheme,
		consoleKeymap(actions),
	];
}

/**
 * The document to send for one operation of the editor's document: the
 * operation named `operationName`, else the one under the cursor, else the first.
 *
 * Aidbox's `/$graphql` ignores `operationName` and refuses documents with
 * several operations, so the other definitions are blanked out, except the
 * fragments the operation uses. Line breaks stay, so the error locations in
 * the response still point into the editor's text. A document that doesn't
 * parse goes as is: the server reports the syntax error.
 */
export function operationToRun(
	query: string,
	offset: number,
	operationName?: string,
): { query: string; operationName?: string } {
	let document: DocumentNode;
	try {
		document = parse(query);
	} catch {
		return { query };
	}
	const operations = document.definitions.filter(
		(definition): definition is OperationDefinitionNode =>
			definition.kind === Kind.OPERATION_DEFINITION,
	);
	if (operations.length < 2 && operationName === undefined) return { query };
	const operation =
		operationName === undefined
			? (operations.find(
					({ loc }) => loc && loc.start <= offset && offset <= loc.end,
				) ?? operations[0])
			: operations.find(({ name }) => name?.value === operationName);
	if (!operation) {
		throw new Error(`The query has no operation named "${operationName}"`);
	}

	const fragments = new Map<string, FragmentDefinitionNode>();
	for (const definition of document.definitions) {
		if (definition.kind === Kind.FRAGMENT_DEFINITION) {
			fragments.set(definition.name.value, definition);
		}
	}
	const kept = new Set<DefinitionNode>([operation]);
	const pending: DefinitionNode[] = [operation];
	for (let node = pending.pop(); node; node = pending.pop()) {
		visit(node, {
			FragmentSpread(spread) {
				const fragment = fragments.get(spread.name.value);
				if (fragment && !kept.has(fragment)) {
					kept.add(fragment);
					pending.push(fragment);
				}
			},
		});
	}

	let text = query;
	for (const definition of document.definitions) {
		const { loc } = definition;
		if (kept.has(definition) || !loc) continue;
		text =
			text.slice(0, loc.start) +
			text.slice(loc.start, loc.end).replace(/[^\n]/g, " ") +
			text.slice(loc.end);
	}
	return {
		query: text,
		...(operation.name && { operationName: operation.name.value }),
	};
}

/**
 * Parse a document to rewrite with the printer. Throws when the document
 * doesn't parse, or has comments: the printer drops them. `action` names the
 * rewrite in the message.
 */
export function parseWithoutComments(
	query: string,
	action: string,
): DocumentNode {
	const document = parse(query);
	for (
		let token: Token | null | undefined = document.loc?.startToken;
		token;
		token = token.next
	) {
		if (token.kind === TokenKind.COMMENT) {
			throw new Error(`${action} would remove the comments in the query`);
		}
	}
	return document;
}

/** Format a GraphQL document; throws as `parseWithoutComments` does. */
export function prettifyQuery(query: string): string {
	return print(parseWithoutComments(query, "Formatting"));
}
