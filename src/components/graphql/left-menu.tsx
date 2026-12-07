import { Prec } from "@codemirror/state";
import {
	Button,
	CodeEditor,
	Skeleton,
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@health-samurai/react-components";
import { graphqlLanguage } from "cm6-graphql";
import type { GraphQLSchema } from "graphql";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useListArrowNav } from "../db-console/use-list-arrow-nav";
import { DocsExplorer } from "./docs-explorer";
import { type DocsTarget, prettifyQuery } from "./editor";
import type { GraphqlHistoryEntry } from "./history";

export type GraphqlMenuTab = "docs" | "history";

const PREVIEW_CHARS = 100;
const PREVIEW_FORMAT_MAX_CHARS = 20000;

// The kit has no GraphQL mode: as in the query editor, GraphQL goes over sql.
const PREVIEW_EXTENSIONS = [Prec.highest(graphqlLanguage)];

// The SQL console's history labels: "7 Dec" over the entries, "14:06" on each.
// The month comes from en-US: en-GB shortens September to "Sept".
const MONTH_FORMAT = new Intl.DateTimeFormat("en-US", { month: "short" });
const TIME_FORMAT = new Intl.DateTimeFormat("en-GB", {
	hour: "2-digit",
	minute: "2-digit",
});

function formatDay(date: Date) {
	return `${date.getDate()} ${MONTH_FORMAT.format(date)}`;
}

const historyItem =
	"flex items-center gap-2 py-1.5 px-2 rounded cursor-pointer hover:bg-bg-secondary data-[active]:bg-bg-secondary";

function preview(query: string) {
	return query
		.slice(0, PREVIEW_CHARS * 8)
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, PREVIEW_CHARS);
}

/** The entries by day, newest first, as the SQL console groups its history. */
function groupByDay(entries: GraphqlHistoryEntry[]) {
	const days = new Map<string, GraphqlHistoryEntry[]>();
	for (const entry of entries) {
		const day = formatDay(new Date(entry.timestamp));
		const list = days.get(day);
		if (list) list.push(entry);
		else days.set(day, [entry]);
	}
	return [...days];
}

/** The hover preview: the formatted query, as the SQL console shows its commands. */
function HistoryPreview({ entry }: { entry: GraphqlHistoryEntry }) {
	const query = useMemo(() => {
		if (entry.query.length > PREVIEW_FORMAT_MAX_CHARS) {
			return entry.query.slice(0, PREVIEW_FORMAT_MAX_CHARS);
		}
		try {
			return prettifyQuery(entry.query);
		} catch {
			return entry.query;
		}
	}, [entry.query]);
	return (
		<>
			<CodeEditor
				readOnly
				currentValue={query}
				mode="sql"
				additionalExtensions={PREVIEW_EXTENSIONS}
				foldGutter={false}
				lineNumbers={false}
			/>
			{entry.variables && (
				<pre className="typo-code whitespace-pre-wrap mt-1 pt-2 border-t text-text-secondary">
					{entry.variables}
				</pre>
			)}
		</>
	);
}

/**
 * The history list of the SQL console: a search that arrow keys leave for the
 * list, entries by day with their time, the query in a hover preview.
 */
function HistoryList({
	entries,
	onSelect,
	isActive,
}: {
	entries: GraphqlHistoryEntry[];
	onSelect: (entry: GraphqlHistoryEntry) => void;
	isActive: boolean;
}) {
	const [search, setSearch] = useState("");
	const inputRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLDivElement>(null);
	const handleKeyDown = useListArrowNav(
		listRef,
		"button[data-history-item]",
		search,
	);

	useEffect(() => {
		if (isActive) requestAnimationFrame(() => inputRef.current?.focus());
	}, [isActive]);

	const filtered = useMemo(() => {
		const query = search.trim().toLowerCase();
		if (!query) return entries;
		return entries.filter(
			(entry) =>
				entry.query.toLowerCase().includes(query) ||
				entry.variables.toLowerCase().includes(query),
		);
	}, [entries, search]);
	const days = useMemo(() => groupByDay(filtered), [filtered]);

	if (entries.length === 0) {
		return (
			<div className="h-full flex items-center justify-center">
				<span className="text-text-disabled text-xl font-medium whitespace-nowrap">
					No history
				</span>
			</div>
		);
	}

	return (
		<div className="h-full flex flex-col overflow-hidden">
			<div className="flex-none h-10 border-b px-3 flex items-center">
				<input
					ref={inputRef}
					value={search}
					onChange={(event) => setSearch(event.target.value)}
					onKeyDown={handleKeyDown}
					placeholder="Search history..."
					aria-label="Search history"
					className="w-full bg-transparent outline-none typo-body text-text-primary placeholder:text-text-tertiary"
				/>
			</div>
			<div ref={listRef} className="flex-1 min-h-0 overflow-auto pt-1">
				{filtered.length === 0 && (
					<div className="p-4 text-center typo-body-xs text-text-tertiary">
						No history found.
					</div>
				)}
				{days.map(([day, items]) => (
					<div key={day} className="pl-1 pr-3">
						<div className="pl-2 pt-3 pb-2 typo-label-xs text-text-tertiary uppercase">
							{day}
						</div>
						{items.map((entry) => (
							<Tooltip key={entry.id} delayDuration={50}>
								<TooltipTrigger asChild>
									<button
										type="button"
										data-history-item
										onClick={() => onSelect(entry)}
										className={`${historyItem} w-full`}
									>
										<span className="typo-code text-text-body truncate">
											{preview(entry.query)}
										</span>
										<span className="typo-code text-xs! text-text-tertiary shrink-0 ml-auto">
											{TIME_FORMAT.format(new Date(entry.timestamp))}
										</span>
									</button>
								</TooltipTrigger>
								<TooltipContent
									side="right"
									align="start"
									sideOffset={20}
									className="max-w-none px-2 pt-1 pb-2 rounded text-text-primary bg-bg-primary border border-border-secondary"
								>
									<HistoryPreview entry={entry} />
								</TooltipContent>
							</Tooltip>
						))}
					</div>
				))}
			</div>
		</div>
	);
}

function DocsPlaceholder({
	isLoading,
	error,
	onRetry,
}: {
	isLoading: boolean;
	error: Error | null;
	onRetry: () => void;
}) {
	if (isLoading) {
		return (
			<div className="h-full flex flex-col overflow-hidden">
				<div className="flex-none h-10 border-b px-3 flex items-center">
					<input
						disabled
						placeholder="Loading schema..."
						aria-label="Search the schema"
						className="w-full bg-transparent outline-none typo-body text-text-primary placeholder:text-text-tertiary"
					/>
				</div>
				<div className="flex flex-col pt-1 pl-1 pr-3">
					<div className="pl-1 py-2.5">
						<Skeleton className="h-3 w-12" />
					</div>
					{Array.from({ length: 25 }, (_, i) => (
						<div
							key={`skeleton-${String(i)}`}
							className="flex items-center gap-2 py-1.5 px-2"
						>
							<Skeleton className="size-3.5 shrink-0 rounded" />
							<Skeleton
								className="h-3.5 rounded"
								style={{ width: `${45 + ((i * 37) % 40)}%` }}
							/>
						</div>
					))}
				</div>
			</div>
		);
	}
	return (
		<div className="p-4 flex flex-col items-center gap-2 text-center">
			<div className="typo-body text-text-error-primary">
				Failed to load the schema
			</div>
			{error && (
				<div className="typo-body-xs text-text-secondary break-words">
					{error.message}
				</div>
			)}
			<Button variant="secondary" size="small" onClick={onRetry}>
				Retry
			</Button>
		</div>
	);
}

export function GraphqlLeftMenu({
	open,
	tab,
	onTabChange,
	schema,
	schemaLoading,
	schemaError,
	onSchemaReload,
	docsStack,
	onDocsStackChange,
	history,
	onHistorySelect,
}: {
	open: boolean;
	tab: GraphqlMenuTab;
	onTabChange: (tab: GraphqlMenuTab) => void;
	schema: GraphQLSchema | undefined;
	schemaLoading: boolean;
	schemaError: Error | null;
	onSchemaReload: () => void;
	docsStack: DocsTarget[];
	onDocsStackChange: (stack: DocsTarget[]) => void;
	history: GraphqlHistoryEntry[];
	onHistorySelect: (entry: GraphqlHistoryEntry) => void;
}) {
	// The history search takes focus when the history is shown, as in the SQL
	// console, but not when the page opens on it: the query editor has the
	// focus then. A state, not a ref in the list: the tabs unmount the list.
	const historyShown = open && tab === "history";
	const [shownOnLoad, setShownOnLoad] = useState(historyShown);
	if (shownOnLoad && !historyShown) setShownOnLoad(false);
	return (
		<Tabs
			value={tab}
			onValueChange={(value) => onTabChange(value as GraphqlMenuTab)}
			className="h-full min-w-0 overflow-hidden"
		>
			<div className="border-b h-10 bg-bg-secondary">
				<TabsList>
					<TabsTrigger value="docs">Docs</TabsTrigger>
					<TabsTrigger value="history">History</TabsTrigger>
				</TabsList>
			</div>
			<TabsContent value="docs" className="p-0 min-h-0 overflow-hidden">
				{schema ? (
					<DocsExplorer
						schema={schema}
						stack={docsStack}
						onStackChange={onDocsStackChange}
					/>
				) : (
					<DocsPlaceholder
						isLoading={schemaLoading}
						error={schemaError}
						onRetry={onSchemaReload}
					/>
				)}
			</TabsContent>
			<TabsContent value="history" className="p-0 min-h-0 overflow-hidden">
				<HistoryList
					entries={history}
					onSelect={onHistorySelect}
					isActive={historyShown && !shownOnLoad}
				/>
			</TabsContent>
		</Tabs>
	);
}

export function GraphqlLeftMenuToggle({
	open,
	onToggle,
}: {
	open: boolean;
	onToggle: () => void;
}) {
	return (
		<Tooltip delayDuration={600}>
			<TooltipTrigger asChild>
				<Button
					variant="link"
					className="h-full flex-shrink-0 border-b-0 border-r rounded-none!"
					onClick={onToggle}
					aria-label={open ? "Hide docs and history" : "Show docs and history"}
				>
					{open ? (
						<PanelLeftClose className="size-4" />
					) : (
						<PanelLeftOpen className="size-4" />
					)}
				</Button>
			</TooltipTrigger>
			<TooltipContent>Docs / History</TooltipContent>
		</Tooltip>
	);
}
