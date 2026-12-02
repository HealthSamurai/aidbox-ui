import type { Bundle } from "@aidbox-ui/fhir-types/hl7-fhir-r5-core";
import * as HSComp from "@health-samurai/react-components";
import { useQuery } from "@tanstack/react-query";
import {
	ChevronDown,
	ClipboardCheck,
	ClipboardList,
	FileCode2,
	Layers,
	Table,
} from "lucide-react";
import * as React from "react";
import { useAidboxClient } from "../AidboxClient";
import {
	SQL_QUERY_TYPE_CODE,
	SQL_QUERY_TYPE_SYSTEM,
	SQL_VIEW_TYPE_CODE,
} from "./SQLQueryBuilder/types";

// Notebook-specific copy of the SQLQueryBuilder ResourcePicker. Unlike the
// builder, notebooks don't persist a SQLQuery/ViewDefinition resource — they
// just run an existing one — so a `url` is not required: candidates are listed
// regardless of `url`, and the cell references the resource by `Type/id`.

export type CandidateKind =
	| "ViewDefinition"
	| "SQLQuery"
	| "SQLView"
	| "Questionnaire"
	| "QuestionnaireResponse";

type RelatedArtifactRef = { url: string; label?: string };

type CandidateOption = {
	url?: string;
	kind: CandidateKind;
	id: string;
	name?: string;
	title?: string;
	description?: string;
	resource?: string;
	relatedArtifacts?: RelatedArtifactRef[];
	/** A QuestionnaireResponse's questionnaire canonical. */
	questionnaire?: string;
	status?: string;
	createdAt?: string;
};

type RawCandidate = {
	id: string;
	url?: string;
	name?: string;
	title?: string;
	description?: string;
	resource?: string;
	questionnaire?: string;
	status?: string;
	relatedArtifact?: Array<{
		type?: string;
		label?: string;
		resource?: string;
	}>;
	meta?: {
		lastUpdated?: string;
		extension?: Array<{ url?: string; valueInstant?: string }>;
	};
};

function extractCreatedAt(r: RawCandidate): string | undefined {
	const ext = r.meta?.extension;
	if (!ext) return undefined;
	for (const e of ext) {
		if (e.valueInstant) return e.valueInstant;
	}
	return undefined;
}

function referenceFor(c: CandidateOption): string {
	if (c.kind === "SQLQuery" || c.kind === "SQLView") return `Library/${c.id}`;
	return `${c.kind}/${c.id}`;
}

const KIND_ICON: Record<CandidateKind, typeof Table> = {
	ViewDefinition: Table,
	SQLQuery: FileCode2,
	SQLView: Layers,
	Questionnaire: ClipboardList,
	QuestionnaireResponse: ClipboardCheck,
};

const KIND_ACCENT: Record<CandidateKind, string> = {
	ViewDefinition: "text-text-info-primary",
	SQLQuery: "text-text-warning-primary",
	SQLView: "text-text-success-primary",
	Questionnaire: "text-text-info-primary",
	QuestionnaireResponse: "text-text-success-primary",
};

function Badge({ text, accentClass }: { text: string; accentClass: string }) {
	return (
		<span
			className={`shrink-0 text-[11px] leading-4 normal-case whitespace-nowrap ${accentClass}`}
		>
			#{text}
		</span>
	);
}

const SQL_QUERY_TYPE_TOKEN = `${SQL_QUERY_TYPE_SYSTEM}|${SQL_QUERY_TYPE_CODE}`;
const SQL_VIEW_TYPE_TOKEN = `${SQL_QUERY_TYPE_SYSTEM}|${SQL_VIEW_TYPE_CODE}`;

function useDebouncedValue<T>(value: T, delay: number): T {
	const [v, setV] = React.useState(value);
	React.useEffect(() => {
		const id = setTimeout(() => setV(value), delay);
		return () => clearTimeout(id);
	}, [value, delay]);
	return v;
}

const CANDIDATE_SOURCES: {
	kind: CandidateKind;
	url: string;
	params?: Array<[string, string]>;
}[] = [
	{ kind: "ViewDefinition", url: "/fhir/ViewDefinition" },
	{
		kind: "SQLQuery",
		url: "/fhir/Library",
		params: [["type", SQL_QUERY_TYPE_TOKEN]],
	},
	{
		kind: "SQLView",
		url: "/fhir/Library",
		params: [["type", SQL_VIEW_TYPE_TOKEN]],
	},
	{ kind: "Questionnaire", url: "/fhir/Questionnaire" },
	{ kind: "QuestionnaireResponse", url: "/fhir/QuestionnaireResponse" },
];

function toCandidate(r: RawCandidate, kind: CandidateKind): CandidateOption {
	const relatedArtifacts = (r.relatedArtifact ?? []).flatMap((ra) =>
		ra.resource ? [{ url: ra.resource, label: ra.label }] : [],
	);
	return {
		url: r.url,
		kind,
		id: r.id,
		name: r.name,
		title: r.title,
		description: r.description,
		resource: kind === "ViewDefinition" ? r.resource : undefined,
		relatedArtifacts:
			relatedArtifacts.length > 0 ? relatedArtifacts : undefined,
		questionnaire: r.questionnaire,
		status: kind === "QuestionnaireResponse" ? r.status : undefined,
		createdAt: extractCreatedAt(r),
	};
}

function useCandidates(
	search: string,
	enabled = true,
	kinds: CandidateKind[] = ["ViewDefinition", "SQLQuery", "SQLView"],
) {
	const client = useAidboxClient();
	const debouncedSearch = useDebouncedValue(search, 200);
	const kindsKey = kinds.slice().sort().join(",");
	return useQuery<CandidateOption[]>({
		queryKey: ["notebook-resource-candidates", debouncedSearch, kindsKey],
		enabled,
		queryFn: async () => {
			const baseParams: Array<[string, string]> = [
				["_count", "1000"],
				["_sort", "-_createdAt"],
			];
			if (debouncedSearch) baseParams.push(["_ilike", debouncedSearch]);
			const sources = CANDIDATE_SOURCES.filter((s) => kinds.includes(s.kind));
			const results = await Promise.all(
				sources.map((s) =>
					client.request<Bundle>({
						method: "GET",
						url: s.url,
						params: [...baseParams, ...(s.params ?? [])],
					}),
				),
			);
			const out = results.flatMap((res, i) => {
				const kind = sources[i]?.kind;
				if (!kind || !res.isOk()) return [];
				return (res.value.resource.entry ?? []).map((entry) =>
					toCandidate(entry.resource as unknown as RawCandidate, kind),
				);
			});
			out.sort((a, b) => {
				const da = a.createdAt ? new Date(a.createdAt).getTime() : 0;
				const db = b.createdAt ? new Date(b.createdAt).getTime() : 0;
				return db - da;
			});
			return out;
		},
	});
}

export function NotebookResourcePicker({
	value,
	onChange,
	className,
	kinds,
	placeholder,
	searchPlaceholder = "Search view or query…",
}: {
	value: string | undefined;
	onChange: (reference: string) => void;
	className?: string;
	kinds?: CandidateKind[];
	placeholder?: string;
	searchPlaceholder?: string;
}) {
	const [open, setOpen] = React.useState(false);
	const [search, setSearch] = React.useState("");
	const { data: candidates = [] } = useCandidates(search, open, kinds);
	const { data: allCandidates = [] } = useCandidates("", open, kinds);
	const commandRef = React.useRef<HTMLDivElement>(null);
	const lookupByRef = React.useMemo(() => {
		const map = new Map<string, CandidateOption>();
		for (const c of allCandidates) if (c.url) map.set(c.url, c);
		for (const c of candidates) if (c.url) map.set(c.url, c);
		return (url: string) => map.get(url);
	}, [allCandidates, candidates]);

	React.useEffect(() => {
		if (!open) return;
		const id = requestAnimationFrame(() => {
			const list = commandRef.current?.querySelector<HTMLElement>(
				'[data-slot="command-list"]',
			);
			if (list) list.scrollLeft = 0;
		});
		return () => cancelAnimationFrame(id);
	}, [open]);

	return (
		<HSComp.Popover open={open} onOpenChange={setOpen}>
			<HSComp.PopoverTrigger asChild>
				<HSComp.Button
					variant="ghost"
					size="small"
					className={`h-7 px-2 justify-between font-mono text-xs bg-bg-primary hover:bg-bg-quaternary group-hover/tree-item-label:bg-bg-tertiary w-full ${value ? "text-text-primary! hover:text-text-primary!" : ""} ${className ?? ""}`}
					onClick={(e) => e.stopPropagation()}
				>
					<span className={`truncate ${value ? "" : "text-text-tertiary"}`}>
						{value || placeholder || "Select view or query…"}
					</span>
					<ChevronDown className="size-4 shrink-0 opacity-50" />
				</HSComp.Button>
			</HSComp.PopoverTrigger>
			<HSComp.PopoverContent className="w-[640px] p-0" align="start">
				<div ref={commandRef}>
					<HSComp.Command shouldFilter={false}>
						<HSComp.CommandInput
							placeholder={searchPlaceholder}
							value={search}
							onValueChange={setSearch}
						/>
						<HSComp.CommandList>
							<HSComp.CommandEmpty>
								<div className="flex flex-col items-start gap-2 px-4 py-4 normal-case">
									<span className="typo-body text-text-primary">
										No matches
									</span>
								</div>
							</HSComp.CommandEmpty>
							{candidates.map((c) => {
								const label = c.title || c.name || c.id;
								const isView = c.kind === "ViewDefinition";
								const Icon = KIND_ICON[c.kind];
								const kindLabel = c.kind;
								const accentClass = KIND_ACCENT[c.kind];
								const badges: React.ReactNode[] = [];
								if (c.questionnaire) {
									badges.push(
										<Badge
											key="questionnaire"
											text={c.questionnaire}
											accentClass="text-text-info-primary"
										/>,
									);
								}
								if (c.status) {
									badges.push(
										<Badge
											key="status"
											text={c.status}
											accentClass="text-text-secondary"
										/>,
									);
								}
								if (isView && c.resource) {
									badges.push(
										<Badge
											key="resource"
											text={c.resource}
											accentClass="text-text-success-primary"
										/>,
									);
								}
								if (c.relatedArtifacts) {
									for (const ra of c.relatedArtifacts) {
										const linked = lookupByRef(ra.url);
										const isLinkedView =
											linked?.kind === "ViewDefinition" ||
											ra.url.includes("/ViewDefinition/");
										badges.push(
											<Badge
												key={ra.url}
												text={
													linked?.title ?? linked?.name ?? ra.label ?? ra.url
												}
												accentClass={
													isLinkedView
														? "text-text-info-primary"
														: "text-text-warning-primary"
												}
											/>,
										);
									}
								}
								return (
									<HSComp.CommandItem
										key={c.id}
										value={c.id}
										onSelect={() => {
											onChange(referenceFor(c));
											setOpen(false);
										}}
									>
										<div className="flex flex-col min-w-0">
											<div
												className={`flex items-center gap-1.5 typo-label-tiny uppercase tracking-wide ${accentClass}`}
											>
												<Icon className="size-3.5 shrink-0" />
												<span>{kindLabel}</span>
											</div>
											<div className="typo-body text-text-primary truncate first-letter:uppercase mt-0.5">
												{label}
											</div>
											{c.description && (
												<div className="typo-body-xs text-text-secondary mt-0.5 line-clamp-1">
													{c.description}
												</div>
											)}
											{badges.length > 0 && (
												<div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-2">
													{badges}
												</div>
											)}
										</div>
									</HSComp.CommandItem>
								);
							})}
						</HSComp.CommandList>
					</HSComp.Command>
				</div>
			</HSComp.PopoverContent>
		</HSComp.Popover>
	);
}
