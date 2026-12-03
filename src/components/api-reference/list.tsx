import {
	Button,
	cn,
	IconButton,
	Skeleton,
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@health-samurai/react-components";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import * as React from "react";
import { getAidboxBaseURL } from "../../utils";
import { tagSlug } from "../../utils/tag-search";
import { EmptyState } from "../empty-state";
import { TagBadge, TagSearchBar, takeTypedTags } from "../tag-search";
import {
	fhirTitleResolver,
	useApiReference,
	useOperationDefinitions,
} from "./api";
import {
	type ApiOperation,
	type ApiVariant,
	type SearchResult,
	searchOperations,
} from "./model";
import { MethodLabel, PathText } from "./parts";

export interface ApiReferenceListSearch {
	q?: string;
	/** Tags to filter by: section ids, `public`, methods. */
	tags?: string[];
}

export function validateApiReferenceListSearch(
	search: Record<string, unknown>,
): ApiReferenceListSearch {
	const out: ApiReferenceListSearch = {};
	if (typeof search.q === "string" && search.q.length > 0) out.q = search.q;
	const raw = Array.isArray(search.tags) ? search.tags : [search.tags];
	const tags = raw.filter(
		(tag): tag is string => typeof tag === "string" && tag.length > 0,
	);
	if (tags.length > 0) out.tags = tags;
	return out;
}

interface Row {
	operation: ApiOperation;
	/** The route to show: the one that serves a pasted URL or has the words. */
	variant: ApiVariant;
	group?: "exact" | "prefix";
}

function rowsOf(result: SearchResult): Row[] {
	if (result.mode === "url") {
		return result.matches.map((match) => ({
			operation: match.operation,
			variant: match.variant,
			group: match.exact ? "exact" : "prefix",
		}));
	}
	return result.matches.map(({ operation, endpoint }) => ({
		operation,
		variant: endpoint,
	}));
}

function OperationRow({
	row,
	index,
	description,
	focused,
	onTagClick,
}: {
	row: Row;
	index: number;
	/** One line under the path: the summary, or the title when there's none. */
	description: string | undefined;
	focused: boolean;
	onTagClick: (tag: string) => void;
}) {
	const { operation, variant } = row;
	return (
		<li
			data-index={index}
			className={cn(
				"scroll-mt-20 border-b border-border-default transition-colors hover:bg-bg-secondary",
				focused && "bg-bg-secondary",
			)}
		>
			<Link
				to="/api/$operationId"
				params={{ operationId: variant.route.id }}
				className="flex min-w-0 flex-col px-4 py-3"
			>
				<span className="flex min-w-0 items-baseline gap-2">
					<MethodLabel method={operation.method} />
					<PathText
						segments={variant.route.segments}
						className="min-w-0 truncate typo-code text-text-primary"
					/>
				</span>
				{description ? (
					<p className="mt-0.5 typo-body-xs text-text-secondary line-clamp-1">
						{description}
					</p>
				) : null}
				<div className="mt-2 flex flex-wrap gap-x-2 gap-y-0.5">
					{operation.tags.map((tag) => (
						<TagBadge key={tag} text={tag} onClick={() => onTagClick(tag)} />
					))}
				</div>
			</Link>
		</li>
	);
}

function GroupHeading({ children }: { children: React.ReactNode }) {
	return (
		<li className="px-4 pt-6 pb-2 typo-label-xs text-text-secondary first:pt-2">
			{children}
		</li>
	);
}

function LoadingRows() {
	return (
		<ul aria-busy="true" aria-label="Loading operations">
			{["a", "b", "c", "d", "e", "f"].map((key) => (
				<li
					key={key}
					className="flex flex-col gap-2 border-b border-border-default px-4 py-3"
				>
					<Skeleton className="h-5 w-2/5" />
					<Skeleton className="h-4 w-3/5" />
				</li>
			))}
		</ul>
	);
}

/** "/" focuses the search box, unless the user is typing somewhere. */
function useSlashToSearch(inputRef: React.RefObject<HTMLInputElement | null>) {
	React.useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey)
				return;
			const target = event.target;
			if (
				target instanceof HTMLElement &&
				(target.isContentEditable ||
					["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
			)
				return;
			event.preventDefault();
			inputRef.current?.focus();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [inputRef]);
}

/**
 * The operations of the routing table as a list: search by words, `#tags`
 * or a pasted URL, which lists the routes that serve it.
 */
export function ApiReferenceList() {
	const search = useSearch({ from: "/api/" });
	const navigate = useNavigate();
	const urlText = search.q ?? "";
	const chips = search.tags ?? [];

	// Typing updates the list at once; the URL follows shortly after.
	const [inputText, setInputText] = React.useState(urlText);
	const text = React.useDeferredValue(inputText);
	const lastUrlTextRef = React.useRef(urlText);
	React.useEffect(() => {
		if (urlText !== lastUrlTextRef.current) {
			lastUrlTextRef.current = urlText;
			setInputText(urlText);
		}
	}, [urlText]);
	const urlSyncTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
		null,
	);
	const setText = (next: string) => {
		setInputText(next);
		if (urlSyncTimerRef.current) clearTimeout(urlSyncTimerRef.current);
		urlSyncTimerRef.current = setTimeout(() => {
			lastUrlTextRef.current = next;
			void navigate({
				from: "/api/",
				search: (previous) => ({ ...previous, q: next || undefined }),
				replace: true,
			});
		}, 200);
	};
	React.useEffect(
		() => () => {
			if (urlSyncTimerRef.current) clearTimeout(urlSyncTimerRef.current);
		},
		[],
	);
	const setTags = (next: string[]) => {
		void navigate({
			from: "/api/",
			search: (previous) => ({
				...previous,
				tags: next.length > 0 ? next : undefined,
			}),
			replace: true,
		});
	};
	const addTag = (tag: string) => {
		if (chips.some((chip) => tagSlug(chip) === tagSlug(tag))) return;
		setTags([...chips, tag]);
	};
	const updateText = (next: string) => {
		const typed = takeTypedTags(next, chips);
		if (!typed) {
			setText(next);
			return;
		}
		if (typed.chips.length > chips.length) setTags(typed.chips);
		setText(typed.text);
	};
	const clear = () => {
		setTags([]);
		setText("");
	};

	const { reference, isLoading, isFetching, error, refetch } =
		useApiReference();
	const definitions = useOperationDefinitions();
	const fhirTitleOf = fhirTitleResolver(definitions.data ?? []);
	const result = reference
		? searchOperations(
				reference.operations,
				{ query: text, tags: chips.map(tagSlug) },
				getAidboxBaseURL(),
				fhirTitleOf,
			)
		: undefined;
	const rows = result ? rowsOf(result) : [];

	const inputRef = React.useRef<HTMLInputElement | null>(null);
	const focusOnMount = React.useCallback((element: HTMLInputElement | null) => {
		if (element && !inputRef.current) element.focus();
		inputRef.current = element;
	}, []);
	useSlashToSearch(inputRef);

	const listRef = React.useRef<HTMLUListElement>(null);
	const [focusedIndex, setFocusedIndex] = React.useState(-1);
	React.useEffect(() => {
		setFocusedIndex(text && rows.length > 0 ? 0 : -1);
	}, [text, rows.length]);
	React.useEffect(() => {
		if (focusedIndex < 0) return;
		listRef.current
			?.querySelector(`[data-index="${focusedIndex}"]`)
			?.scrollIntoView({ block: "nearest" });
	}, [focusedIndex]);

	const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
		if (event.key === "ArrowDown" || (event.key === "Tab" && !event.shiftKey)) {
			if (rows.length === 0) return;
			event.preventDefault();
			setFocusedIndex((index) => Math.min(index + 1, rows.length - 1));
		} else if (
			event.key === "ArrowUp" ||
			(event.key === "Tab" && event.shiftKey)
		) {
			if (focusedIndex < 0) return;
			event.preventDefault();
			setFocusedIndex((index) => Math.max(index - 1, -1));
		} else if (event.key === "Enter") {
			const row = rows[focusedIndex];
			if (!row) return;
			event.preventDefault();
			void navigate({
				to: "/api/$operationId",
				params: { operationId: row.variant.route.id },
			});
		} else if (event.key === "Escape" && (inputText || chips.length > 0)) {
			event.preventDefault();
			clear();
		}
	};

	const placeholder = reference
		? `Search ${reference.operations.length} operations, or paste a URL…`
		: "Search operations, or paste a URL…";

	let content: React.ReactNode;
	if (isLoading) {
		content = <LoadingRows />;
	} else if (error || !reference) {
		content = (
			<EmptyState
				title="Couldn't load the routing table"
				description={
					error
						? `GET /$routes failed: ${error.message}`
						: "GET /$routes returned nothing."
				}
				action={
					<Button variant="secondary" onClick={refetch}>
						Try again
					</Button>
				}
			/>
		);
	} else if (rows.length === 0) {
		content = (
			<EmptyState
				title={
					result?.mode === "url"
						? "No route serves this URL"
						: "No operations found"
				}
				description={
					result?.mode === "url"
						? "Check the path, or search by words instead."
						: "Try other words or tags, or paste a URL such as /fhir/Patient/123."
				}
			/>
		);
	} else {
		const exactCount = rows.filter((row) => row.group === "exact").length;
		content = (
			<ul ref={listRef}>
				{rows.map((row, index) => (
					<React.Fragment key={row.variant.route.id}>
						{result?.mode === "url" && index === 0 && exactCount > 0 ? (
							<GroupHeading>
								Serves{" "}
								<span className="font-(family-name:--font-family-mono)">
									{result.path}
								</span>
							</GroupHeading>
						) : null}
						{result?.mode === "url" && index === exactCount ? (
							<GroupHeading>
								Paths under{" "}
								<span className="font-(family-name:--font-family-mono)">
									{result.path}
								</span>
							</GroupHeading>
						) : null}
						<OperationRow
							row={row}
							index={index}
							description={
								row.operation.summary ??
								row.operation.title ??
								fhirTitleOf(row.operation)
							}
							focused={index === focusedIndex}
							onTagClick={addTag}
						/>
					</React.Fragment>
				))}
			</ul>
		);
	}

	return (
		<div className="h-full overflow-y-auto pb-24">
			<div className="sticky top-0 z-10 bg-bg-primary py-4 shadow-[0_10px_10px_0_var(--color-bg-primary)]">
				<div className="mx-auto max-w-[990px] px-8 flex items-start gap-2">
					<TagSearchBar
						chips={chips}
						textPart={inputText}
						placeholder={placeholder}
						inputRef={focusOnMount}
						onTextChange={updateText}
						onRemoveChip={(chip) =>
							setTags(chips.filter((item) => item !== chip))
						}
						onClear={clear}
						onInputKeyDown={onKeyDown}
					/>
					<div className="flex h-9 items-center">
						<Tooltip>
							<TooltipTrigger asChild>
								<IconButton
									variant="ghost"
									aria-label="Reload the routing table"
									onClick={refetch}
									icon={
										<RefreshCw className={cn(isFetching && "animate-spin")} />
									}
								/>
							</TooltipTrigger>
							<TooltipContent>Reload the routing table</TooltipContent>
						</Tooltip>
					</div>
				</div>
			</div>
			<div className="mx-auto max-w-[990px] px-8">{content}</div>
		</div>
	);
}
