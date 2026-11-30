import {
	Button,
	ComplexTypeIcon,
	ExtensionIcon,
	ReferenceIcon,
	ResourceIcon,
	TypCodeIcon,
	UnionIcon,
} from "@health-samurai/react-components";
import {
	type GraphQLArgument,
	type GraphQLField,
	type GraphQLInputField,
	type GraphQLInputObjectType,
	type GraphQLInterfaceType,
	type GraphQLNamedType,
	type GraphQLObjectType,
	type GraphQLSchema,
	type GraphQLType,
	getNamedType,
	isEnumType,
	isInputObjectType,
	isInterfaceType,
	isLeafType,
	isObjectType,
	isUnionType,
} from "graphql";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, type UIEvent, useRef, useState } from "react";
import { useLocalStorage } from "../../hooks";
import { useListArrowNav } from "../db-console/use-list-arrow-nav";
import type { DocsTarget } from "./editor";
import { kindLabel, resourceTypeNames } from "./schema";

/** Rows the root list renders at first and adds each time it is scrolled to the end. */
const PAGE_SIZE = 200;

type SchemaField = GraphQLField<unknown, unknown> | GraphQLInputField;
type OpenTarget = (target: DocsTarget) => void;

const collator = new Intl.Collator("en");

const listItem =
	"flex w-full items-center gap-2 py-1.5 px-2 rounded cursor-pointer text-left hover:bg-bg-secondary data-[active]:bg-bg-secondary";
const detailRow =
	"flex w-full min-w-0 items-center gap-2 pl-4 pr-3 py-1.5 border-b border-border-secondary last:border-b-0 text-left";

function matches(name: string, search: string) {
	return name.toLowerCase().includes(search);
}

/** Items whose names contain `search`: prefix matches first, then by name. */
function filterByName<T extends { name: string }>(
	items: readonly T[],
	search: string,
): T[] {
	const rank = (item: T) =>
		search && !item.name.toLowerCase().startsWith(search) ? 1 : 0;
	return items
		.filter((item) => matches(item.name, search))
		.sort((a, b) => rank(a) - rank(b) || collator.compare(a.name, b.name));
}

/**
 * Aidbox adds `<resources>_as_<path>` fields to resource types: the resources
 * that reference this one through `<path>`. They take search parameters and
 * outnumber the resource's own elements, so they get a section of their own.
 */
function isReverseReference(field: SchemaField) {
	return field.name.includes("_as_");
}

function hasFields(
	type: GraphQLNamedType,
): type is GraphQLObjectType | GraphQLInterfaceType | GraphQLInputObjectType {
	return isObjectType(type) || isInterfaceType(type) || isInputObjectType(type);
}

function signature(field: SchemaField) {
	const args = "args" in field ? field.args.length : 0;
	const count =
		args > 0 ? `(${args} ${args === 1 ? "argument" : "arguments"})` : "";
	return `${field.name}${count}: ${String(field.type)}`;
}

/** The kit's FHIR icons, the same ones the query editor's completion shows. */
function TypeIcon({
	type,
	resources,
}: {
	type: GraphQLType;
	resources: Set<string>;
}) {
	const named = getNamedType(type);
	let icon: ReactNode;
	if (resources.has(named.name)) icon = <ResourceIcon />;
	// Aidbox names the type of each reference element `Ref<Resource>_<path>`.
	else if (named.name === "Reference" || /^Ref[A-Z]/.test(named.name))
		icon = <ReferenceIcon />;
	else if (named.name === "Extension") icon = <ExtensionIcon />;
	else if (isUnionType(named)) icon = <UnionIcon />;
	else if (isLeafType(named)) icon = <TypCodeIcon />;
	else icon = <ComplexTypeIcon />;
	return <span className="flex shrink-0 [&_svg]:size-3.5">{icon}</span>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<div className="border-b border-border-secondary">
			<div className="flex items-center px-4 h-6 bg-bg-tertiary border-b border-border-secondary">
				<span className="typo-label-xs text-text-tertiary uppercase">
					{title}
				</span>
			</div>
			{children}
		</div>
	);
}

function Note({
	children,
	className = "text-text-secondary",
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<p
			className={`px-4 py-2 border-b border-border-secondary typo-body-xs whitespace-pre-wrap break-words ${className}`}
		>
			{children}
		</p>
	);
}

function NoResults() {
	return (
		<div className="p-4 text-center typo-body-xs text-text-tertiary">
			No results found.
		</div>
	);
}

/** A row in a section: name on the left, its type on the right. */
function DetailRow({
	icon,
	name,
	detail,
	title,
	deprecated,
	onClick,
}: {
	icon: ReactNode;
	name: string;
	detail?: string;
	title?: string;
	deprecated?: boolean;
	onClick?: (() => void) | undefined;
}) {
	const content = (
		<>
			{icon}
			<span
				className={`${detail ? "shrink-0 max-w-[65%]" : "min-w-0"} truncate typo-body-xs ${deprecated ? "text-text-tertiary line-through" : "text-text-primary"}`}
			>
				{name}
			</span>
			{detail && (
				<span className="ml-auto pl-2 min-w-0 truncate typo-body-xs text-text-tertiary">
					{detail}
				</span>
			)}
		</>
	);
	if (!onClick) {
		return (
			<div className={detailRow} title={title}>
				{content}
			</div>
		);
	}
	return (
		<button
			type="button"
			data-docs-item
			className={`${detailRow} cursor-pointer hover:bg-bg-secondary data-[active]:bg-bg-secondary`}
			title={title}
			onClick={onClick}
		>
			{content}
		</button>
	);
}

function FieldRow({
	parent,
	field,
	resources,
	onOpen,
}: {
	parent: string;
	field: SchemaField;
	resources: Set<string>;
	onOpen: OpenTarget;
}) {
	const named = getNamedType(field.type);
	// A field with arguments or notes opens its own page. A plain field opens
	// its type, and a plain scalar field has nothing more to show.
	const hasPage =
		("args" in field && field.args.length > 0) ||
		!!field.description ||
		!!field.deprecationReason;
	const target: DocsTarget | undefined = hasPage
		? { type: parent, field: field.name }
		: isLeafType(named)
			? undefined
			: { type: named.name };
	const title = signature(field);
	return (
		<DetailRow
			icon={<TypeIcon type={field.type} resources={resources} />}
			name={field.name}
			detail={String(field.type)}
			title={
				field.deprecationReason
					? `${title}\nDeprecated: ${field.deprecationReason}`
					: title
			}
			deprecated={!!field.deprecationReason}
			onClick={target && (() => onOpen(target))}
		/>
	);
}

function ArgumentRow({
	arg,
	resources,
	onOpen,
}: {
	arg: GraphQLArgument;
	resources: Set<string>;
	onOpen: OpenTarget;
}) {
	const named = getNamedType(arg.type);
	const title = `${arg.name}: ${String(arg.type)}`;
	return (
		<DetailRow
			icon={<TypeIcon type={arg.type} resources={resources} />}
			name={arg.name}
			detail={String(arg.type)}
			title={arg.description ? `${title}\n${arg.description}` : title}
			deprecated={!!arg.deprecationReason}
			onClick={
				isInputObjectType(named)
					? () => onOpen({ type: named.name })
					: undefined
			}
		/>
	);
}

function TypePage({
	schema,
	type,
	search,
	resources,
	onOpen,
}: {
	schema: GraphQLSchema;
	type: GraphQLNamedType;
	search: string;
	resources: Set<string>;
	onOpen: OpenTarget;
}) {
	const description = type.description && <Note>{type.description}</Note>;
	const typeRow = (member: GraphQLNamedType) => (
		<DetailRow
			key={member.name}
			icon={<TypeIcon type={member} resources={resources} />}
			name={member.name}
			onClick={() => onOpen({ type: member.name })}
		/>
	);

	if (hasFields(type)) {
		const fields = filterByName(Object.values(type.getFields()), search);
		const own = fields.filter((field) => !isReverseReference(field));
		const reverse = fields.filter(isReverseReference);
		const interfaces = isInputObjectType(type)
			? []
			: filterByName(type.getInterfaces(), search);
		const implementations = isInterfaceType(type)
			? filterByName(schema.getPossibleTypes(type), search)
			: [];
		const fieldRows = (list: SchemaField[]) =>
			list.map((field) => (
				<FieldRow
					key={field.name}
					parent={type.name}
					field={field}
					resources={resources}
					onOpen={onOpen}
				/>
			));
		return (
			<>
				{description}
				{interfaces.length > 0 && (
					<Section title="Implements">{interfaces.map(typeRow)}</Section>
				)}
				{own.length > 0 && <Section title="Fields">{fieldRows(own)}</Section>}
				{reverse.length > 0 && (
					<Section title="Reverse references">{fieldRows(reverse)}</Section>
				)}
				{implementations.length > 0 && (
					<Section title="Implementations">
						{implementations.map(typeRow)}
					</Section>
				)}
				{fields.length + interfaces.length + implementations.length === 0 && (
					<NoResults />
				)}
			</>
		);
	}

	if (isUnionType(type)) {
		const members = filterByName(type.getTypes(), search);
		return (
			<>
				{description}
				{members.length > 0 ? (
					<Section title="Possible types">{members.map(typeRow)}</Section>
				) : (
					<NoResults />
				)}
			</>
		);
	}

	if (isEnumType(type)) {
		const values = filterByName(type.getValues(), search);
		return (
			<>
				{description}
				{values.length > 0 ? (
					<Section title="Values">
						{values.map((value) => (
							<DetailRow
								key={value.name}
								icon={<TypeIcon type={type} resources={resources} />}
								name={value.name}
								title={value.description ?? value.name}
								deprecated={!!value.deprecationReason}
							/>
						))}
					</Section>
				) : (
					<NoResults />
				)}
			</>
		);
	}

	return (
		description || (
			<Note className="text-text-tertiary">
				A scalar is a single value and has no fields.
			</Note>
		)
	);
}

function FieldPage({
	field,
	search,
	resources,
	onOpen,
}: {
	field: SchemaField;
	search: string;
	resources: Set<string>;
	onOpen: OpenTarget;
}) {
	const named = getNamedType(field.type);
	const allArgs = "args" in field ? field.args : [];
	const args = filterByName(allArgs, search);
	return (
		<>
			{field.description && <Note>{field.description}</Note>}
			{field.deprecationReason && (
				<Note className="text-text-warning-primary">
					Deprecated: {field.deprecationReason}
				</Note>
			)}
			<Section title="Type">
				<DetailRow
					icon={<TypeIcon type={field.type} resources={resources} />}
					name={String(field.type)}
					onClick={
						isLeafType(named) ? undefined : () => onOpen({ type: named.name })
					}
				/>
			</Section>
			{allArgs.length > 0 &&
				(args.length > 0 ? (
					<Section title="Arguments">
						{args.map((arg) => (
							<ArgumentRow
								key={arg.name}
								arg={arg}
								resources={resources}
								onOpen={onOpen}
							/>
						))}
					</Section>
				) : (
					<NoResults />
				))}
		</>
	);
}

type RootRow =
	| { kind: "group"; id: string; title: string; open: boolean }
	| { kind: "field"; parent: string; field: GraphQLField<unknown, unknown> }
	| { kind: "type"; type: GraphQLNamedType };

/**
 * The root list: the fields of the operation types, then all named types.
 * While searching every group with matches is open; otherwise the groups start
 * collapsed, like the schemas in the SQL console's Structure tab, so the types
 * group stays in sight below the hundreds of query fields.
 */
function rootRows(
	schema: GraphQLSchema,
	search: string,
	expanded: Record<string, boolean>,
): RootRow[] {
	const rows: RootRow[] = [];
	const addGroup = (id: string, title: string, items: RootRow[]) => {
		if (search && items.length === 0) return;
		const open = !!search || !!expanded[id];
		rows.push({ kind: "group", id, title, open });
		if (open) rows.push(...items);
	};
	const operations = [
		["query", "Query", schema.getQueryType()],
		["mutation", "Mutation", schema.getMutationType()],
		["subscription", "Subscription", schema.getSubscriptionType()],
	] as const;
	for (const [id, title, type] of operations) {
		if (!type) continue;
		addGroup(
			id,
			title,
			filterByName(Object.values(type.getFields()), search).map(
				(field): RootRow => ({ kind: "field", parent: type.name, field }),
			),
		);
	}
	const types = Object.values(schema.getTypeMap()).filter(
		(type) => !type.name.startsWith("__"),
	);
	addGroup(
		"types",
		"Types",
		filterByName(types, search).map(
			(type): RootRow => ({ kind: "type", type }),
		),
	);
	return rows;
}

function RootRowView({
	row,
	searching,
	resources,
	onToggle,
	onOpen,
}: {
	row: RootRow;
	searching: boolean;
	resources: Set<string>;
	onToggle: (id: string, open: boolean) => void;
	onOpen: OpenTarget;
}) {
	if (row.kind === "group") {
		return (
			<button
				type="button"
				data-docs-group
				disabled={searching}
				className="flex w-full items-center gap-1 pl-1 py-2.5 typo-label-xs text-text-tertiary uppercase enabled:cursor-pointer enabled:hover:text-text-secondary data-[active]:bg-bg-secondary data-[active]:text-text-secondary"
				onClick={() => onToggle(row.id, !row.open)}
			>
				<ChevronRight
					className={`size-3 transition-transform duration-150 ${row.open ? "rotate-90" : ""}`}
				/>
				{row.title}
			</button>
		);
	}
	if (row.kind === "field") {
		const { parent, field } = row;
		return (
			<button
				type="button"
				data-docs-item
				className={listItem}
				title={signature(field)}
				onClick={() => onOpen({ type: parent, field: field.name })}
			>
				<TypeIcon type={field.type} resources={resources} />
				<span className="typo-code text-text-primary truncate">
					{field.name}
				</span>
			</button>
		);
	}
	const { type } = row;
	return (
		<button
			type="button"
			data-docs-item
			className={listItem}
			title={`${kindLabel(type)} ${type.name}`}
			onClick={() => onOpen({ type: type.name })}
		>
			<TypeIcon type={type} resources={resources} />
			<span className="typo-code text-text-primary truncate">{type.name}</span>
		</button>
	);
}

function rowKey(row: RootRow) {
	if (row.kind === "group") return `group:${row.id}`;
	if (row.kind === "field") return `field:${row.parent}.${row.field.name}`;
	return `type:${row.type.name}`;
}

type DocsPage =
	| { kind: "root" }
	| { kind: "missing"; heading: string }
	| { kind: "field"; heading: string; field: SchemaField }
	| { kind: "type"; heading: string; type: GraphQLNamedType; label: string };

function resolvePage(
	schema: GraphQLSchema,
	target: DocsTarget | undefined,
	resources: Set<string>,
): DocsPage {
	if (!target) return { kind: "root" };
	const missing: DocsPage = {
		kind: "missing",
		heading: target.field ? `${target.type}.${target.field}` : target.type,
	};
	const type = schema.getType(target.type);
	if (!type) return missing;
	if (!target.field) {
		const label = resources.has(type.name) ? "resource" : kindLabel(type);
		return { kind: "type", heading: type.name, type, label };
	}
	const field = hasFields(type) ? type.getFields()[target.field] : undefined;
	if (!field) return missing;
	// Root fields need no prefix: `PatientList`, not `QueryType.PatientList`.
	const isRoot = [
		schema.getQueryType(),
		schema.getMutationType(),
		schema.getSubscriptionType(),
	].some((root) => root?.name === type.name);
	const heading = isRoot ? field.name : `${type.name}.${field.name}`;
	return { kind: "field", heading, field };
}

/** The search box placeholder, or `undefined` when the page has no list. */
function searchPlaceholder(page: DocsPage): string | undefined {
	if (page.kind === "root") return "Search fields and types...";
	if (page.kind === "field") {
		const { field } = page;
		return "args" in field && field.args.length > 0
			? "Search arguments..."
			: undefined;
	}
	if (page.kind !== "type") return undefined;
	if (isUnionType(page.type)) return "Search types...";
	if (isEnumType(page.type)) return "Search values...";
	return isLeafType(page.type) ? undefined : "Search fields...";
}

/**
 * Schema documentation in the style of the SQL console's Structure tab: the
 * root list of query fields and types, and pages for a type or a field.
 * `stack` is the navigation history; an empty stack is the root list.
 */
export function DocsExplorer({
	schema,
	stack,
	onStackChange,
}: {
	schema: GraphQLSchema;
	stack: DocsTarget[];
	onStackChange: (stack: DocsTarget[]) => void;
}) {
	const [search, setSearch] = useState("");
	const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
	const [expanded, setExpanded] = useLocalStorage<Record<string, boolean>>({
		key: "graphql-console-docs-groups",
		defaultValue: {},
		getInitialValueInEffect: false,
	});
	const listRef = useRef<HTMLDivElement>(null);
	const query = search.trim().toLowerCase();
	const handleKeyDown = useListArrowNav(
		listRef,
		query
			? "button[data-docs-item]"
			: "button[data-docs-group], button[data-docs-item]",
		query,
	);
	const resources = resourceTypeNames(schema);
	const current = stack[stack.length - 1];
	const page = resolvePage(schema, current, resources);
	const placeholder = searchPlaceholder(page);
	const rows = page.kind === "root" ? rootRows(schema, query, expanded) : [];

	const navigate = (next: DocsTarget[]) => {
		setSearch("");
		setVisibleCount(PAGE_SIZE);
		onStackChange(next);
	};
	const open = (target: DocsTarget) => navigate([...stack, target]);
	const back = () => navigate(stack.slice(0, -1));

	const changeSearch = (value: string) => {
		setSearch(value);
		setVisibleCount(PAGE_SIZE);
		if (listRef.current) listRef.current.scrollTop = 0;
	};

	const handleScroll = (event: UIEvent<HTMLDivElement>) => {
		const list = event.currentTarget;
		if (
			rows.length > visibleCount &&
			list.scrollTop + list.clientHeight >= list.scrollHeight - 200
		) {
			setVisibleCount(visibleCount + PAGE_SIZE);
		}
	};

	let content: ReactNode;
	if (page.kind === "root") {
		content =
			rows.length === 0 ? (
				<NoResults />
			) : (
				<div className="pt-1 pb-2 pl-1 pr-3">
					{rows.slice(0, visibleCount).map((row) => (
						<RootRowView
							key={rowKey(row)}
							row={row}
							searching={!!query}
							resources={resources}
							onToggle={(id, isOpen) =>
								setExpanded({ ...expanded, [id]: isOpen })
							}
							onOpen={open}
						/>
					))}
				</div>
			);
	} else if (page.kind === "missing") {
		content = (
			<Note className="text-text-tertiary">
				{page.heading} is not in the schema.
			</Note>
		);
	} else if (page.kind === "field") {
		content = (
			<FieldPage
				field={page.field}
				search={query}
				resources={resources}
				onOpen={open}
			/>
		);
	} else {
		content = (
			<TypePage
				schema={schema}
				type={page.type}
				search={query}
				resources={resources}
				onOpen={open}
			/>
		);
	}

	return (
		<div className="h-full flex flex-col overflow-hidden">
			{page.kind !== "root" && (
				<div className="flex-none flex items-center gap-1 h-10 pl-2 pr-3 border-b bg-bg-secondary min-w-0">
					<Button
						variant="ghost"
						size="small"
						onClick={back}
						aria-label="Back"
						className="shrink-0"
					>
						<ChevronLeft className="size-4" />
					</Button>
					<span
						className="typo-label text-text-primary truncate"
						title={page.heading}
					>
						{page.heading}
					</span>
					{page.kind === "type" && (
						<span className="ml-auto pl-2 shrink-0 typo-body-xs text-text-tertiary">
							{page.label}
						</span>
					)}
				</div>
			)}
			{placeholder && (
				<div className="flex-none h-10 border-b px-3 flex items-center">
					<input
						value={search}
						onChange={(event) => changeSearch(event.target.value)}
						onKeyDown={handleKeyDown}
						placeholder={placeholder}
						aria-label="Search the schema"
						className="w-full bg-transparent outline-none typo-body text-text-primary placeholder:text-text-tertiary"
					/>
				</div>
			)}
			<div
				key={current ? `${current.type}.${current.field ?? ""}` : "root"}
				ref={listRef}
				onScroll={handleScroll}
				className="flex-1 min-h-0 overflow-auto"
			>
				{content}
			</div>
		</div>
	);
}
