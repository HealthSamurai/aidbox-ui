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
	PanelBottomClose,
	PanelBottomOpen,
	PlayIcon,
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
import HeadersEditor from "../rest/headers-editor";
import type { SplitDirection } from "../Split";
import {
	closeTabs,
	DEFAULT_GRAPHQL_TAB,
	deserializeTabs,
	GraphqlActiveTabs,
	type GraphqlTab,
	openTab,
	selectTab,
	tabTitle,
} from "./active-tabs";
import {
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
import { graphqlErrors, postGraphql } from "./request";
import { ResponsePane, type ResponseState } from "./response-pane";
import { describeSchemaItem, searchSchema, useGraphqlSchema } from "./schema";
import {
	definedVariables,
	type GraphqlVariable,
	variableRows,
	variablesJson,
	variablesObject,
	withEmptyRow,
} from "./variables";

const IS_MAC = navigator.platform?.includes("Mac");

type Issue = { line: number; message?: string };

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

/**
 * The header of the variables panel. Collapsed, it is the last line of the
 * query panel, like the SQL console's collapsed results.
 */
function VariablesHeader({
	open,
	onToggle,
}: {
	open: boolean;
	onToggle: () => void;
}) {
	return (
		<div
			className={`flex items-center justify-between flex-none gap-2 h-10 px-4 bg-bg-secondary ${open ? "border-b" : "border-t"}`}
		>
			<span className="typo-label text-text-secondary">Variables</span>
			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						variant="link"
						size="small"
						onClick={onToggle}
						aria-label={open ? "Hide variables" : "Show variables"}
					>
						{open ? <PanelBottomClose /> : <PanelBottomOpen />}
					</Button>
				</TooltipTrigger>
				<TooltipContent align="end">
					{open ? "Collapse" : "Expand"}
				</TooltipContent>
			</Tooltip>
		</div>
	);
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
		deserialize: deserializeTabs,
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
	const hasVariables = selectedTab.variables.some(
		(row) => row.name || row.value,
	);
	const variablesOpen = selectedTab.variablesOpen ?? hasVariables;

	const [queryView, setQueryView] = useState<EditorView | null>(null);
	const focusVariablesRef = useRef(false);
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
	const currentVariables = () => variablesJson(selectedTab.variables);
	const updateVariables = (
		update: (rows: GraphqlVariable[]) => GraphqlVariable[],
		open?: boolean,
	) =>
		setTabs((previous) =>
			previous.map((tab) =>
				tab.selected
					? {
							...tab,
							variables: withEmptyRow(update(tab.variables)),
							...(open !== undefined && { variablesOpen: open }),
						}
					: tab,
			),
		);
	// Edits come from the open form, which then stays open even when emptied.
	const handleVariableChange = (index: number, row: GraphqlVariable) =>
		updateVariables(
			(rows) =>
				rows.map((item, i) => (i === index ? { ...item, ...row } : item)),
			true,
		);
	const handleVariableRemove = (index: number) =>
		updateVariables((rows) => rows.filter((_, i) => i !== index), true);
	const toggleVariables = () => {
		// The form mounts on the next render and takes focus then.
		focusVariablesRef.current = !variablesOpen;
		if (variablesOpen) queryView?.focus();
		updateVariables((rows) => rows, !variablesOpen);
	};

	const setTabRunning = (id: string, value: boolean) =>
		setRunning((previous) => {
			const next = new Set(previous);
			if (value) next.add(id);
			else next.delete(id);
			return next;
		});

	// WebMCP passes the rows it has just set: the tab state isn't updated yet.
	const run = async (
		operationName?: string,
		rows = selectedTab.variables,
	): Promise<ResponseState> => {
		const id = tabId;
		const text = currentQuery();
		const variables = variablesObject(rows);
		if (!text.trim()) {
			const message = "The query is empty";
			toast.error(message);
			return { kind: "failed", message };
		}
		let request: { query: string; operationName?: string };
		try {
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
					...(variables && { variables }),
				},
				controller.signal,
			);
			result = {
				state: { kind: "done", response },
				issues: issueLines(response.body),
			};
			history.add(text, variables ? JSON.stringify(variables) : "");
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
		let rows: GraphqlVariable[] = [];
		try {
			rows = variableRows(variables);
		} catch {
			// History keeps only variables that were sent, so this is valid JSON.
		}
		const json = variablesJson(rows);
		const existing = tabs.find(
			(tab) => tab.query === query && variablesJson(tab.variables) === json,
		);
		if (existing) {
			setTabs(selectTab(tabs, existing.id));
			return existing.id;
		}
		const opened = openTab(tabs, query, rows);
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

	const onQueryView = useCallback((view: EditorView) => {
		setQueryView(view);
		requestAnimationFrame(() => view.focus());
	}, []);
	// Opened with the button, the form takes focus to type a name. Checkboxes
	// render a hidden checkbox input on their first render; skip those.
	const variablesFormRef = useCallback((node: HTMLDivElement | null) => {
		if (!node || !focusVariablesRef.current) return;
		focusVariablesRef.current = false;
		node
			.querySelector<HTMLInputElement>('input:not([type="checkbox"])')
			?.focus();
	}, []);

	const actionsRef = useRef({} as GraphqlConsoleActions);
	const consoleActions: GraphqlConsoleActions = {
		getQuery: currentQuery,
		setQuery: (text) => replaceDocument(queryView, text),
		getVariables: currentVariables,
		setVariables: (text) => {
			const rows = variableRows(text);
			updateVariables(() => rows, rows.some((row) => row.name) || undefined);
		},
		prettify,
		run: async (operationName, variables) =>
			toRunResult(
				await run(
					operationName,
					variables === undefined ? undefined : variableRows(variables),
				),
			),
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
			const opened = openTab(tabs, query, variableRows(variables));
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

	// Cmd/Ctrl+Enter runs from anywhere on the page, as in the REST console.
	// The query editor and the name suggestions handle it themselves.
	useEffect(() => {
		const runOnShortcut = (event: KeyboardEvent) => {
			if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
			if (event.defaultPrevented) return;
			event.preventDefault();
			editorActionsRef.current.run();
		};
		document.addEventListener("keydown", runOnShortcut);
		return () => document.removeEventListener("keydown", runOnShortcut);
	}, []);

	const runShortcut = IS_MAC ? "⌘+Enter" : "Ctrl+Enter";
	const prettifyShortcut = IS_MAC ? "⌘+⇧+F" : "Ctrl+Shift+F";
	const hasQuery = !!selectedTab.query.trim();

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
								<ResizablePanelGroup
									direction="vertical"
									className="flex-1 min-h-0"
									autoSaveId="graphql-console-query-variables"
								>
									<ResizablePanel
										id="query"
										order={1}
										defaultSize={60}
										minSize={20}
									>
										<div className="flex flex-col h-full">
											<div className="flex-1 min-h-0">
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
											{!variablesOpen && (
												<VariablesHeader
													open={false}
													onToggle={toggleVariables}
												/>
											)}
										</div>
									</ResizablePanel>
									{variablesOpen && (
										<>
											<ResizableHandle />
											<ResizablePanel
												id="variables"
												order={2}
												defaultSize={40}
												minSize={15}
											>
												<div className="flex flex-col h-full">
													<VariablesHeader open onToggle={toggleVariables} />
													<div
														ref={variablesFormRef}
														className="flex-1 min-h-0 overflow-auto bg-bg-primary"
													>
														<HeadersEditor
															key={tabId}
															headers={selectedTab.variables}
															onHeaderChange={handleVariableChange}
															onHeaderRemove={handleVariableRemove}
															suggestions={definedVariables(selectedTab.query)}
														/>
													</div>
												</div>
											</ResizablePanel>
										</>
									)}
								</ResizablePanelGroup>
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
