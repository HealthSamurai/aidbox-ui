import {
	Button,
	Skeleton,
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@health-samurai/react-components";
import type { GraphQLSchema } from "graphql";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { useMemo, useState } from "react";
import { DocsExplorer } from "./docs-explorer";
import type { DocsTarget } from "./editor";
import type { GraphqlHistoryEntry } from "./history";

export type GraphqlMenuTab = "docs" | "history";

const PREVIEW_CHARS = 100;

function preview(query: string) {
	return query
		.slice(0, PREVIEW_CHARS * 8)
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, PREVIEW_CHARS);
}

function formatTime(timestamp: string) {
	const date = new Date(timestamp);
	const sameDay = date.toDateString() === new Date().toDateString();
	return sameDay
		? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
		: date.toLocaleDateString([], { day: "numeric", month: "short" });
}

function HistoryList({
	entries,
	onSelect,
	onRemove,
}: {
	entries: GraphqlHistoryEntry[];
	onSelect: (entry: GraphqlHistoryEntry) => void;
	onRemove: (id: string) => void;
}) {
	const [search, setSearch] = useState("");
	const filtered = useMemo(() => {
		const query = search.trim().toLowerCase();
		if (!query) return entries;
		return entries.filter(
			(entry) =>
				entry.query.toLowerCase().includes(query) ||
				entry.variables.toLowerCase().includes(query),
		);
	}, [entries, search]);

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
					value={search}
					onChange={(event) => setSearch(event.target.value)}
					placeholder="Search history..."
					aria-label="Search history"
					className="w-full bg-transparent outline-none typo-body text-text-primary placeholder:text-text-tertiary"
				/>
			</div>
			<div className="flex-1 min-h-0 overflow-auto py-1 pl-1 pr-3">
				{filtered.length === 0 && (
					<div className="p-4 text-center typo-body-xs text-text-tertiary">
						No history found.
					</div>
				)}
				{filtered.map((entry) => (
					<div
						key={entry.id}
						className="group flex items-center rounded hover:bg-bg-secondary"
					>
						<Tooltip delayDuration={300}>
							<TooltipTrigger asChild>
								<button
									type="button"
									onClick={() => onSelect(entry)}
									className="flex flex-1 min-w-0 items-center gap-2 py-1.5 pl-2 cursor-pointer"
								>
									<span className="typo-code text-text-body truncate">
										{preview(entry.query)}
									</span>
									<span className="typo-code text-xs! text-text-tertiary shrink-0 ml-auto">
										{formatTime(entry.timestamp)}
									</span>
								</button>
							</TooltipTrigger>
							<TooltipContent
								side="right"
								align="start"
								sideOffset={20}
								className="max-w-xl max-h-96 overflow-hidden px-3 py-2 rounded text-text-primary bg-bg-primary border border-border-secondary"
							>
								<pre className="typo-code whitespace-pre-wrap">
									{entry.query}
								</pre>
								{entry.variables && (
									<pre className="typo-code whitespace-pre-wrap mt-2 pt-2 border-t text-text-secondary">
										{entry.variables}
									</pre>
								)}
							</TooltipContent>
						</Tooltip>
						<button
							type="button"
							onClick={() => onRemove(entry.id)}
							aria-label="Remove from history"
							className="invisible group-hover:visible px-1.5 text-text-tertiary hover:text-text-primary cursor-pointer"
						>
							<X className="size-3.5" />
						</button>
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
	onHistoryRemove,
}: {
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
	onHistoryRemove: (id: string) => void;
}) {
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
					onRemove={onHistoryRemove}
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
