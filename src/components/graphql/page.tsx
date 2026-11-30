import type { EditorView } from "@codemirror/view";
import {
	Button,
	CodeEditor,
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
	Separator,
	Tooltip,
	TooltipContent,
	TooltipTrigger,
	toast,
} from "@health-samurai/react-components";
import { updateSchema } from "cm6-graphql";
import {
	AlignLeft,
	LoaderCircle,
	PlayIcon,
	RefreshCw,
	Square,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ImperativePanelHandle } from "react-resizable-panels";
import { useAidboxClient } from "../../AidboxClient";
import { useLocalStorage } from "../../hooks";
import { useVimMode } from "../../shared/vim-mode";
import { useWebMCPGraphqlConsole } from "../../webmcp/graphql-console";
import type {
	GraphqlConsoleActions,
	GraphqlRunResult,
} from "../../webmcp/graphql-console-context";
import {
	consoleKeymap,
	type DocsTarget,
	type GraphqlEditorActions,
	graphqlEditorExtensions,
	operationToRun,
	prettifyQuery,
} from "./editor";
import { type GraphqlHistoryEntry, useGraphqlHistory } from "./history";
import {
	GraphqlLeftMenu,
	GraphqlLeftMenuToggle,
	type GraphqlMenuTab,
} from "./left-menu";
import { graphqlErrors, parseVariables, postGraphql } from "./request";
import { ResponsePane, type ResponseState } from "./response-pane";
import { describeSchemaItem, searchSchema, useGraphqlSchema } from "./schema";

const DEFAULT_QUERY = `query {
  PatientList(_count: 5) {
    id
    name {
      family
      given
    }
    observations_as_subject {
      id
      code {
        coding {
          code
        }
      }
    }
  }
}
`;

const IS_MAC = navigator.platform?.includes("Mac");

function replaceDocument(view: EditorView | null, text: string) {
	if (!view || view.state.doc.toString() === text) return;
	view.dispatch({
		changes: { from: 0, to: view.state.doc.length, insert: text },
	});
}

function toRunResult(state: ResponseState): GraphqlRunResult {
	if (state.kind === "cancelled") return { error: "Request cancelled" };
	if (state.kind === "failed") return { error: state.message };
	const { response } = state;
	return {
		status: response.status,
		statusText: response.statusText,
		duration: Math.round(response.duration),
		errors: graphqlErrors(response.body).length,
		body: response.body,
	};
}

// Lines of the run query that the server reported errors at.
function issueLines(body: string) {
	return graphqlErrors(body).flatMap((error) =>
		(error.locations ?? []).map(({ line }) => ({
			line,
			message: error.message,
		})),
	);
}

export function GraphqlConsolePage() {
	const client = useAidboxClient();
	const vimMode = useVimMode();
	const schemaQuery = useGraphqlSchema();
	const schema = schemaQuery.data;
	const history = useGraphqlHistory();

	// Each browser tab keeps its own text (sync: false): the editors are not
	// controlled, so text from another tab would not show up in them.
	const [query, setQuery] = useLocalStorage<string>({
		key: "graphql-console-query",
		defaultValue: DEFAULT_QUERY,
		getInitialValueInEffect: false,
		sync: false,
	});
	const [variables, setVariables] = useLocalStorage<string>({
		key: "graphql-console-variables",
		defaultValue: "",
		getInitialValueInEffect: false,
		sync: false,
	});
	const [menuOpen, setMenuOpen] = useLocalStorage<boolean>({
		key: "graphql-console-left-menu-open",
		defaultValue: true,
		getInitialValueInEffect: false,
	});
	const [menuTab, setMenuTab] = useLocalStorage<GraphqlMenuTab>({
		key: "graphql-console-left-menu-tab",
		defaultValue: "docs",
		getInitialValueInEffect: false,
	});
	const [docsStack, setDocsStack] = useState<DocsTarget[]>([]);
	const [responseState, setResponseState] = useState<ResponseState | null>(
		null,
	);
	const [isRunning, setIsRunning] = useState(false);
	const [issues, setIssues] = useState<{ line: number; message?: string }[]>(
		[],
	);

	const [queryView, setQueryView] = useState<EditorView | null>(null);
	const variablesViewRef = useRef<EditorView | null>(null);
	const controllerRef = useRef<AbortController | null>(null);
	const leftPanelRef = useRef<ImperativePanelHandle>(null);

	// The panel reports later changes itself; only the stored state at mount
	// needs applying.
	const initialMenuOpen = useRef(menuOpen);
	useEffect(() => {
		if (!initialMenuOpen.current) leftPanelRef.current?.collapse();
	}, []);

	useEffect(() => {
		if (queryView) updateSchema(queryView, schema);
	}, [queryView, schema]);

	const currentQuery = () => queryView?.state.doc.toString() ?? query;
	const currentVariables = () =>
		variablesViewRef.current?.state.doc.toString() ?? variables;

	const run = async (operationName?: string): Promise<ResponseState> => {
		const text = currentQuery();
		const variablesText = currentVariables();
		if (!text.trim()) {
			const message = "The query is empty";
			toast.error(message);
			return { kind: "failed", message };
		}
		let parsedVariables: Record<string, unknown> | undefined;
		let request: { query: string; operationName?: string };
		try {
			parsedVariables = parseVariables(variablesText);
			request = operationToRun(
				text,
				queryView?.state.selection.main.head ?? 0,
				operationName,
			);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			toast.error(message);
			return { kind: "failed", message };
		}

		controllerRef.current?.abort();
		const controller = new AbortController();
		controllerRef.current = controller;
		setIsRunning(true);
		let state: ResponseState;
		try {
			const response = await postGraphql(
				client,
				{
					...request,
					...(parsedVariables && { variables: parsedVariables }),
				},
				controller.signal,
			);
			state = { kind: "done", response };
			setIssues(issueLines(response.body));
			history.add(text, variablesText);
		} catch (error) {
			if (controller.signal.aborted) return { kind: "cancelled" };
			state = {
				kind: "failed",
				message: error instanceof Error ? error.message : String(error),
			};
			setIssues([]);
		}
		if (controllerRef.current === controller) {
			controllerRef.current = null;
			setIsRunning(false);
			setResponseState(state);
		}
		return state;
	};

	const stop = () => {
		const controller = controllerRef.current;
		if (!controller) return;
		controller.abort();
		controllerRef.current = null;
		setIsRunning(false);
		setResponseState({ kind: "cancelled" });
	};

	const prettify = () => {
		const text = currentQuery();
		if (text.trim()) {
			try {
				replaceDocument(queryView, prettifyQuery(text));
			} catch (error) {
				toast.error("Can't prettify the query", {
					description: error instanceof Error ? error.message : String(error),
				});
			}
		}
		try {
			const parsed = parseVariables(currentVariables());
			if (parsed) {
				replaceDocument(
					variablesViewRef.current,
					JSON.stringify(parsed, null, 2),
				);
			}
		} catch {
			// Invalid variables stay as typed; running the query reports them.
		}
	};

	const openMenu = (tab: GraphqlMenuTab) => {
		setMenuTab(tab);
		setMenuOpen(true);
		leftPanelRef.current?.expand();
	};

	const showDocs = (target: DocsTarget) => {
		openMenu("docs");
		setDocsStack((stack) => {
			const top = stack[stack.length - 1];
			if (top?.type === target.type && top?.field === target.field) {
				return stack;
			}
			return [...stack, target];
		});
	};

	const openHistoryEntry = (entry: GraphqlHistoryEntry) => {
		replaceDocument(queryView, entry.query);
		replaceDocument(variablesViewRef.current, entry.variables);
		setQuery(entry.query);
		setVariables(entry.variables);
	};

	// CodeMirror keymaps and tooltips are created once; they call the current
	// handlers through this ref.
	const editorActionsRef = useRef<GraphqlEditorActions>({
		run: () => {},
		prettify: () => {},
		showDocs: () => {},
	});

	const queryExtensions = useMemo(
		() => graphqlEditorExtensions(editorActionsRef),
		[],
	);
	const variablesExtensions = useMemo(
		() => [consoleKeymap(editorActionsRef)],
		[],
	);

	const handleQueryChange = useCallback(
		(value: string) => {
			setQuery(value);
			// Error lines point into the query that was run.
			setIssues((current) => (current.length > 0 ? [] : current));
		},
		[setQuery],
	);

	const onQueryView = useCallback((view: EditorView) => {
		setQueryView(view);
		requestAnimationFrame(() => view.focus());
	}, []);
	const onVariablesView = useCallback((view: EditorView) => {
		variablesViewRef.current = view;
	}, []);

	const actionsRef = useRef({} as GraphqlConsoleActions);
	const consoleActions: GraphqlConsoleActions = {
		getQuery: currentQuery,
		setQuery: (text) => replaceDocument(queryView, text),
		getVariables: currentVariables,
		setVariables: (text) => replaceDocument(variablesViewRef.current, text),
		prettify,
		run: async (operationName) => toRunResult(await run(operationName)),
		getResponse: () => (responseState ? toRunResult(responseState) : null),
		getSchemaStatus: () => {
			if (schema) {
				return {
					status: "ready",
					types: Object.keys(schema.getTypeMap()).length,
				};
			}
			if (schemaQuery.error) {
				return { status: "error", error: schemaQuery.error.message };
			}
			return { status: "loading" };
		},
		reloadSchema: async () => {
			await schemaQuery.refetch();
		},
		searchSchema: (term, limit) =>
			schema ? searchSchema(schema, term, limit) : null,
		describe: (type, field) =>
			schema ? describeSchemaItem(schema, type, field) : null,
		openDocs: (type, field) => showDocs(field ? { type, field } : { type }),
		getHistory: (search, limit) => {
			const term = search?.toLowerCase();
			return history.entries
				.filter(
					(entry) =>
						!term ||
						entry.query.toLowerCase().includes(term) ||
						entry.variables.toLowerCase().includes(term),
				)
				.slice(0, limit);
		},
		openHistoryEntry: (id) => {
			const entry = history.entries.find((item) => item.id === id);
			if (!entry) return false;
			openHistoryEntry(entry);
			return true;
		},
	};
	useEffect(() => {
		editorActionsRef.current = {
			run: () => {
				run();
			},
			prettify,
			showDocs,
		};
		actionsRef.current = consoleActions;
	});
	useWebMCPGraphqlConsole(actionsRef);

	const runShortcut = IS_MAC ? "⌘+Enter" : "Ctrl+Enter";
	const prettifyShortcut = IS_MAC ? "⌘+⇧+F" : "Ctrl+Shift+F";

	return (
		<ResizablePanelGroup
			direction="horizontal"
			className="w-full h-full"
			autoSaveId="graphql-console-horizontal-panel"
		>
			<ResizablePanel
				ref={leftPanelRef}
				defaultSize={22}
				minSize={15}
				maxSize={60}
				collapsible
				collapsedSize={0}
				onCollapse={() => setMenuOpen(false)}
				onExpand={() => setMenuOpen(true)}
			>
				<GraphqlLeftMenu
					tab={menuTab}
					onTabChange={setMenuTab}
					schema={schema}
					schemaLoading={schemaQuery.isLoading}
					schemaError={schemaQuery.error}
					onSchemaReload={() => schemaQuery.refetch()}
					docsStack={docsStack}
					onDocsStackChange={setDocsStack}
					history={history.entries}
					onHistorySelect={openHistoryEntry}
					onHistoryRemove={history.remove}
					onHistoryClear={history.clear}
				/>
			</ResizablePanel>
			{menuOpen && <ResizableHandle />}
			<ResizablePanel defaultSize={78} minSize={40}>
				<div className="flex flex-col h-full min-w-0">
					<div className="flex items-center h-10 flex-none border-b bg-bg-secondary">
						<GraphqlLeftMenuToggle
							open={menuOpen}
							onToggle={() =>
								menuOpen
									? leftPanelRef.current?.collapse()
									: leftPanelRef.current?.expand()
							}
						/>
						<Tooltip delayDuration={300}>
							<TooltipTrigger asChild>
								<Button
									variant="link"
									className="h-full! flex-shrink-0 border-b-0 rounded-none!"
									onClick={prettify}
									aria-label="Prettify"
								>
									<AlignLeft className="w-4 h-4" />
								</Button>
							</TooltipTrigger>
							<TooltipContent side="bottom">
								Prettify {prettifyShortcut}
							</TooltipContent>
						</Tooltip>
						<Separator orientation="vertical" className="h-6!" />
						<div className="w-[84px] h-full flex items-center justify-start">
							{isRunning ? (
								<Button
									variant="link"
									size="regular"
									className="text-text-error-primary! pl-2.5 pr-3 h-full! rounded-none!"
									onClick={stop}
								>
									<Square className="w-3.5 h-3.5 fill-current" />
									STOP
								</Button>
							) : (
								<Tooltip delayDuration={300}>
									<TooltipTrigger asChild>
										<Button
											variant="link"
											size="regular"
											className="text-text-link! pl-2.5 pr-3 h-full! rounded-none!"
											onClick={() => run()}
											disabled={!query.trim()}
										>
											<PlayIcon className="w-4 h-4 fill-current text-text-link" />
											RUN
										</Button>
									</TooltipTrigger>
									<TooltipContent side="bottom">
										Run the operation under the cursor {runShortcut}
									</TooltipContent>
								</Tooltip>
							)}
						</div>
						<div className="ml-auto flex items-center gap-2 pr-2">
							{schemaQuery.error && !schemaQuery.isFetching && (
								<Tooltip>
									<TooltipTrigger asChild>
										<span className="typo-body-xs text-text-error-primary">
											Schema unavailable
										</span>
									</TooltipTrigger>
									<TooltipContent className="max-w-md break-words">
										{schemaQuery.error.message}
									</TooltipContent>
								</Tooltip>
							)}
							{schemaQuery.isFetching ? (
								<span className="flex items-center gap-1.5 typo-body-xs text-text-tertiary">
									<LoaderCircle className="size-3.5 animate-spin" />
									Loading schema
								</span>
							) : (
								<Tooltip>
									<TooltipTrigger asChild>
										<Button
											variant="ghost"
											size="small"
											onClick={() => schemaQuery.refetch()}
											aria-label="Reload schema"
										>
											<RefreshCw className="size-4" />
										</Button>
									</TooltipTrigger>
									<TooltipContent side="bottom" align="end">
										Reload schema
									</TooltipContent>
								</Tooltip>
							)}
						</div>
					</div>
					<ResizablePanelGroup
						direction="horizontal"
						className="flex-1 min-h-0"
						autoSaveId="graphql-console-editor-panel"
					>
						<ResizablePanel defaultSize={50} minSize={20}>
							<ResizablePanelGroup
								direction="vertical"
								autoSaveId="graphql-console-query-panel"
							>
								<ResizablePanel defaultSize={75} minSize={20}>
									<CodeEditor
										mode="sql"
										defaultValue={query}
										onChange={handleQueryChange}
										additionalExtensions={queryExtensions}
										viewCallback={onQueryView}
										issueLineNumbers={issues}
										placeholder="query { PatientList(_count: 5) { id } }"
										vimMode={vimMode}
									/>
								</ResizablePanel>
								<ResizableHandle />
								<ResizablePanel defaultSize={25} minSize={10}>
									<div className="flex flex-col h-full">
										<div className="flex items-center flex-none h-10 px-4 border-b bg-bg-secondary">
											<span className="typo-label text-text-secondary">
												Variables
											</span>
										</div>
										<div className="flex-1 min-h-0">
											<CodeEditor
												mode="json"
												defaultValue={variables}
												onChange={setVariables}
												additionalExtensions={variablesExtensions}
												viewCallback={onVariablesView}
												placeholder='{ "id": "pt-1" }'
												foldGutter={false}
												vimMode={vimMode}
											/>
										</div>
									</div>
								</ResizablePanel>
							</ResizablePanelGroup>
						</ResizablePanel>
						<ResizableHandle />
						<ResizablePanel defaultSize={50} minSize={20}>
							<ResponsePane state={responseState} isRunning={isRunning} />
						</ResizablePanel>
					</ResizablePanelGroup>
				</div>
			</ResizablePanel>
		</ResizablePanelGroup>
	);
}
