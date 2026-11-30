import type { EditorView } from "@codemirror/view";
import {
	Button,
	CodeEditor,
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
	Separator,
	Tabs,
	TabsList,
	TabsTrigger,
	Tooltip,
	TooltipContent,
	TooltipTrigger,
	toast,
} from "@health-samurai/react-components";
import { updateSchema } from "cm6-graphql";
import { AlignLeft, LoaderCircle, PlayIcon, Square } from "lucide-react";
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
import type { SplitDirection } from "../Split";
import {
	closeTabs,
	DEFAULT_GRAPHQL_TAB,
	GraphqlActiveTabs,
	type GraphqlTab,
	openTab,
	selectTab,
	tabTitle,
} from "./active-tabs";
import {
	consoleKeymap,
	type DocsTarget,
	type GraphqlEditorActions,
	graphqlEditorExtensions,
	operationToRun,
	prettifyQuery,
} from "./editor";
import { useGraphqlHistory } from "./history";
import {
	GraphqlLeftMenu,
	GraphqlLeftMenuToggle,
	type GraphqlMenuTab,
} from "./left-menu";
import { graphqlErrors, parseVariables, postGraphql } from "./request";
import { ResponsePane, type ResponseState } from "./response-pane";
import { describeSchemaItem, searchSchema, useGraphqlSchema } from "./schema";

const IS_MAC = navigator.platform?.includes("Mac");

type Issue = { line: number; message?: string };

type EditorTab = "query" | "variables";

/** The last run of a tab and the error lines it reported. */
type TabRun = { state: ResponseState; issues: Issue[] };

const NO_ISSUES: Issue[] = [];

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
function issueLines(body: string): Issue[] {
	return graphqlErrors(body).flatMap((error) =>
		(error.locations ?? []).map(({ line }) => ({
			line,
			message: error.message,
		})),
	);
}

function withEntry<V>(map: ReadonlyMap<string, V>, key: string, value?: V) {
	const next = new Map(map);
	if (value === undefined) next.delete(key);
	else next.set(key, value);
	return next;
}

export function GraphqlConsolePage() {
	const client = useAidboxClient();
	const vimMode = useVimMode();
	const schemaQuery = useGraphqlSchema();
	const schema = schemaQuery.data;
	const history = useGraphqlHistory();

	// Each browser tab keeps its own query tabs (sync: false): the editors are
	// not controlled, so text from another browser tab would not show up in
	// them.
	const [tabs, setTabs] = useLocalStorage<GraphqlTab[]>({
		key: "graphql-console-tabs",
		defaultValue: [DEFAULT_GRAPHQL_TAB],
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
	const [panelsMode, setPanelsMode] = useLocalStorage<SplitDirection>({
		key: "graphql-console-panels-mode",
		defaultValue: "vertical",
		getInitialValueInEffect: false,
	});
	const [docsStack, setDocsStack] = useState<DocsTarget[]>([]);
	const [editorTab, setEditorTab] = useState<EditorTab>("query");
	// Runs live in memory per tab, like the SQL console's results.
	const [runs, setRuns] = useState<ReadonlyMap<string, TabRun>>(
		() => new Map(),
	);
	const [running, setRunning] = useState<ReadonlySet<string>>(() => new Set());
	const controllersRef = useRef(new Map<string, AbortController>());

	const selectedTab =
		tabs.find((tab) => tab.selected) ?? tabs[0] ?? DEFAULT_GRAPHQL_TAB;
	const tabId = selectedTab.id;
	const tabRun = runs.get(tabId);
	const isRunning = running.has(tabId);

	const [queryView, setQueryView] = useState<EditorView | null>(null);
	const variablesViewRef = useRef<EditorView | null>(null);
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

	const currentQuery = () =>
		queryView?.state.doc.toString() ?? selectedTab.query;
	const currentVariables = () =>
		variablesViewRef.current?.state.doc.toString() ?? selectedTab.variables;

	const setTabRunning = (id: string, value: boolean) =>
		setRunning((previous) => {
			const next = new Set(previous);
			if (value) next.add(id);
			else next.delete(id);
			return next;
		});

	const run = async (operationName?: string): Promise<ResponseState> => {
		const id = tabId;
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

		controllersRef.current.get(id)?.abort();
		const controller = new AbortController();
		controllersRef.current.set(id, controller);
		setTabRunning(id, true);
		let result: TabRun;
		try {
			const response = await postGraphql(
				client,
				{
					...request,
					...(parsedVariables && { variables: parsedVariables }),
				},
				controller.signal,
			);
			result = {
				state: { kind: "done", response },
				issues: issueLines(response.body),
			};
			history.add(text, variablesText);
		} catch (error) {
			if (controller.signal.aborted) return { kind: "cancelled" };
			result = {
				state: {
					kind: "failed",
					message: error instanceof Error ? error.message : String(error),
				},
				issues: [],
			};
		}
		if (controllersRef.current.get(id) === controller) {
			controllersRef.current.delete(id);
			setTabRunning(id, false);
			setRuns((previous) => withEntry(previous, id, result));
		}
		return result.state;
	};

	const stop = () => {
		const controller = controllersRef.current.get(tabId);
		if (!controller) return;
		controller.abort();
		controllersRef.current.delete(tabId);
		setTabRunning(tabId, false);
		setRuns((previous) =>
			withEntry(previous, tabId, { state: { kind: "cancelled" }, issues: [] }),
		);
	};

	const handleTabsClosed = (ids: string[]) => {
		for (const id of ids) {
			controllersRef.current.get(id)?.abort();
			controllersRef.current.delete(id);
		}
		const closed = new Set(ids);
		setRuns(
			(previous) => new Map([...previous].filter(([id]) => !closed.has(id))),
		);
		setRunning(
			(previous) => new Set([...previous].filter((id) => !closed.has(id))),
		);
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

	/** Select the tab with this text, or open one, as the SQL console does. */
	const openQuery = (query: string, variables: string) => {
		const existing = tabs.find(
			(tab) => tab.query === query && tab.variables === variables,
		);
		if (existing) {
			setTabs(selectTab(tabs, existing.id));
			return existing.id;
		}
		const opened = openTab(tabs, query, variables);
		setTabs(opened.tabs);
		return opened.tab.id;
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
			setTabs((previous) =>
				previous.map((tab) => (tab.selected ? { ...tab, query: value } : tab)),
			);
			// Error lines point into the query that was run.
			setRuns((previous) => {
				const current = previous.get(tabId);
				if (!current || current.issues.length === 0) return previous;
				return withEntry(previous, tabId, { ...current, issues: [] });
			});
		},
		[setTabs, tabId],
	);
	const handleVariablesChange = useCallback(
		(value: string) =>
			setTabs((previous) =>
				previous.map((tab) =>
					tab.selected ? { ...tab, variables: value } : tab,
				),
			),
		[setTabs],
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
		getResponse: () => (tabRun ? toRunResult(tabRun.state) : null),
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
			openQuery(entry.query, entry.variables);
			return true;
		},
		listTabs: () =>
			tabs.map((tab) => ({
				id: tab.id,
				title: tabTitle(tab.query),
				selected: tab.id === tabId,
			})),
		selectTab: (id) => {
			if (!tabs.some((tab) => tab.id === id)) return false;
			setTabs(selectTab(tabs, id));
			return true;
		},
		addTab: (query = "", variables = "") => {
			const opened = openTab(tabs, query, variables);
			setTabs(opened.tabs);
			return opened.tab.id;
		},
		closeTab: (id = tabId) => {
			if (!tabs.some((tab) => tab.id === id)) return false;
			setTabs(closeTabs(tabs, [id]));
			handleTabsClosed([id]);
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
	const hasQuery = !!selectedTab.query.trim();
	const hasVariables = !!selectedTab.variables.trim();

	return (
		<ResizablePanelGroup
			direction="horizontal"
			className="w-full h-full"
			autoSaveId="graphql-console-horizontal-panel"
		>
			<ResizablePanel
				ref={leftPanelRef}
				defaultSize={20}
				minSize={20}
				maxSize={80}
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
					onHistorySelect={(entry) => openQuery(entry.query, entry.variables)}
					onHistoryRemove={history.remove}
				/>
			</ResizablePanel>
			{menuOpen && <ResizableHandle />}
			<ResizablePanel defaultSize={80} minSize={40}>
				<div className="flex flex-col h-full min-w-0">
					<div className="flex h-10 w-full border-b">
						<GraphqlLeftMenuToggle
							open={menuOpen}
							onToggle={() =>
								menuOpen
									? leftPanelRef.current?.collapse()
									: leftPanelRef.current?.expand()
							}
						/>
						<div className="grow min-w-0">
							<GraphqlActiveTabs
								tabs={tabs}
								setTabs={setTabs}
								onTabsClosed={handleTabsClosed}
							/>
						</div>
					</div>
					<ResizablePanelGroup
						direction={panelsMode}
						className="flex-1 min-h-0"
						autoSaveId="graphql-console-request-response"
					>
						<ResizablePanel defaultSize={50} minSize={20}>
							<div className="flex flex-col h-full">
								<div className="flex items-center bg-bg-secondary flex-none h-10 border-b">
									<Tooltip delayDuration={300}>
										<TooltipTrigger asChild>
											<Button
												variant="link"
												className="h-full! flex-shrink-0 border-b-0 rounded-none!"
												onClick={prettify}
												disabled={!hasQuery}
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
														disabled={!hasQuery}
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
									<Separator orientation="vertical" className="h-6!" />
									<Tabs
										value={editorTab}
										onValueChange={(value) => setEditorTab(value as EditorTab)}
										className="pl-1"
									>
										<TabsList>
											<TabsTrigger value="query">Query</TabsTrigger>
											<TabsTrigger value="variables" className="gap-1.5">
												Variables
												{hasVariables && (
													<span
														className="size-1.5 rounded-full bg-text-link"
														title="Variables are set"
													/>
												)}
											</TabsTrigger>
										</TabsList>
									</Tabs>
									<div className="ml-auto flex items-center pr-4 min-w-0">
										{schemaQuery.isFetching ? (
											<span className="flex items-center gap-1.5 typo-body-xs text-text-tertiary">
												<LoaderCircle className="size-3.5 animate-spin" />
												Loading schema
											</span>
										) : (
											schemaQuery.error && (
												<Tooltip>
													<TooltipTrigger asChild>
														<span className="typo-body-xs text-text-error-primary truncate">
															Schema unavailable
														</span>
													</TooltipTrigger>
													<TooltipContent className="max-w-md break-words">
														{schemaQuery.error.message}
													</TooltipContent>
												</Tooltip>
											)
										)}
									</div>
								</div>
								{/* Both editors stay mounted, so switching keeps cursor and undo. */}
								<div
									className={`flex-1 min-h-0 ${editorTab === "query" ? "" : "hidden"}`}
								>
									<CodeEditor
										key={`query-${tabId}`}
										mode="sql"
										defaultValue={selectedTab.query}
										onChange={handleQueryChange}
										additionalExtensions={queryExtensions}
										viewCallback={onQueryView}
										issueLineNumbers={tabRun?.issues ?? NO_ISSUES}
										placeholder="query { PatientList(_count: 5) { id } }"
										vimMode={vimMode}
									/>
								</div>
								<div
									className={`flex-1 min-h-0 ${editorTab === "variables" ? "" : "hidden"}`}
								>
									<CodeEditor
										key={`variables-${tabId}`}
										mode="json"
										defaultValue={selectedTab.variables}
										onChange={handleVariablesChange}
										additionalExtensions={variablesExtensions}
										viewCallback={onVariablesView}
										placeholder='{ "n": 5 }'
										foldGutter={false}
										vimMode={vimMode}
									/>
								</div>
							</div>
						</ResizablePanel>
						<ResizableHandle />
						<ResizablePanel defaultSize={50} minSize={10}>
							<ResponsePane
								state={tabRun?.state ?? null}
								isRunning={isRunning}
								split={panelsMode}
								onSplitChange={setPanelsMode}
							/>
						</ResizablePanel>
					</ResizablePanelGroup>
				</div>
			</ResizablePanel>
		</ResizablePanelGroup>
	);
}
