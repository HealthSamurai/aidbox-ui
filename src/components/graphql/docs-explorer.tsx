import { Button } from "@health-samurai/react-components";
import {
	type GraphQLArgument,
	type GraphQLField,
	type GraphQLInputField,
	type GraphQLNamedType,
	type GraphQLSchema,
	type GraphQLType,
	getNamedType,
	isEnumType,
	isInputObjectType,
	isInterfaceType,
	isObjectType,
	isUnionType,
} from "graphql";
import { ChevronLeft } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import type { DocsTarget } from "./editor";
import { kindLabel } from "./schema";

const MAX_TYPE_MATCHES = 50;

function TypeLink({
	type,
	onOpen,
}: {
	type: GraphQLType;
	onOpen: (target: DocsTarget) => void;
}) {
	const text = String(type);
	const name = getNamedType(type).name;
	const at = text.indexOf(name);
	return (
		<span className="typo-code text-text-secondary">
			{text.slice(0, at)}
			<button
				type="button"
				className="text-text-link hover:underline cursor-pointer"
				onClick={() => onOpen({ type: name })}
			>
				{name}
			</button>
			{text.slice(at + name.length)}
		</span>
	);
}

function Description({ text }: { text?: string | null | undefined }) {
	if (!text) return null;
	return (
		<p className="px-3 pb-2 typo-body-xs text-text-secondary whitespace-pre-wrap">
			{text}
		</p>
	);
}

function SectionTitle({ children }: { children: ReactNode }) {
	return (
		<div className="px-3 pt-3 pb-1 typo-label-xs text-text-tertiary uppercase">
			{children}
		</div>
	);
}

function FieldRow({
	parent,
	field,
	onOpen,
}: {
	parent: string;
	field: GraphQLField<unknown, unknown> | GraphQLInputField;
	onOpen: (target: DocsTarget) => void;
}) {
	const args = "args" in field ? field.args.length : 0;
	// The argument count stays out of the row to keep it short; the field page
	// lists the arguments.
	const title = `${field.name}${args > 0 ? `(${args} arguments)` : ""}: ${String(field.type)}`;
	return (
		<div
			className="px-3 py-1 hover:bg-bg-secondary break-words"
			title={field.deprecationReason ? `${title} (deprecated)` : title}
		>
			<button
				type="button"
				className="typo-code text-text-primary hover:underline cursor-pointer"
				onClick={() => onOpen({ type: parent, field: field.name })}
			>
				{field.name}
			</button>
			<span className="typo-code text-text-tertiary">: </span>
			<TypeLink type={field.type} onOpen={onOpen} />
			{field.deprecationReason && (
				<span className="ml-2 typo-body-xs text-text-warning-primary">
					deprecated
				</span>
			)}
		</div>
	);
}

function ArgumentRow({
	arg,
	onOpen,
}: {
	arg: GraphQLArgument;
	onOpen: (target: DocsTarget) => void;
}) {
	return (
		<div className="px-3 py-1 break-words">
			<span className="typo-code text-text-primary">{arg.name}</span>
			<span className="typo-code text-text-tertiary">: </span>
			<TypeLink type={arg.type} onOpen={onOpen} />
			{arg.description && (
				<div className="typo-body-xs text-text-secondary whitespace-pre-wrap">
					{arg.description}
				</div>
			)}
		</div>
	);
}

function matches(name: string, search: string) {
	return name.toLowerCase().includes(search);
}

function FieldsList({
	type,
	search,
	onOpen,
}: {
	type: GraphQLNamedType;
	search: string;
	onOpen: (target: DocsTarget) => void;
}) {
	if (isObjectType(type) || isInterfaceType(type) || isInputObjectType(type)) {
		const fields = Object.values(type.getFields()).filter((field) =>
			matches(field.name, search),
		);
		return (
			<>
				<SectionTitle>Fields ({fields.length})</SectionTitle>
				{fields.map((field) => (
					<FieldRow
						key={field.name}
						parent={type.name}
						field={field}
						onOpen={onOpen}
					/>
				))}
			</>
		);
	}
	if (isUnionType(type)) {
		const members = type
			.getTypes()
			.filter((member) => matches(member.name, search));
		return (
			<>
				<SectionTitle>Possible types ({members.length})</SectionTitle>
				{members.map((member) => (
					<div key={member.name} className="px-3 py-1 break-words">
						<TypeLink type={member} onOpen={onOpen} />
					</div>
				))}
			</>
		);
	}
	if (isEnumType(type)) {
		const values = type
			.getValues()
			.filter((value) => matches(value.name, search));
		return (
			<>
				<SectionTitle>Values ({values.length})</SectionTitle>
				{values.map((value) => (
					<div key={value.name} className="px-3 py-1">
						<span className="typo-code text-text-primary">{value.name}</span>
						<Description text={value.description} />
					</div>
				))}
			</>
		);
	}
	return null;
}

function TypePage({
	type,
	search,
	onOpen,
}: {
	type: GraphQLNamedType;
	search: string;
	onOpen: (target: DocsTarget) => void;
}) {
	return (
		<>
			<div className="px-3 pt-3 pb-2 typo-code text-text-secondary">
				{kindLabel(type)}{" "}
				<span className="text-text-primary font-semibold">{type.name}</span>
			</div>
			<Description text={type.description} />
			<FieldsList type={type} search={search} onOpen={onOpen} />
		</>
	);
}

function FieldPage({
	parent,
	field,
	search,
	onOpen,
}: {
	parent: GraphQLNamedType;
	field: GraphQLField<unknown, unknown> | GraphQLInputField;
	search: string;
	onOpen: (target: DocsTarget) => void;
}) {
	const args =
		"args" in field
			? field.args.filter((arg) => matches(arg.name, search))
			: [];
	return (
		<>
			<div className="px-3 pt-3 pb-2 break-words">
				<button
					type="button"
					className="typo-code text-text-link hover:underline cursor-pointer"
					onClick={() => onOpen({ type: parent.name })}
				>
					{parent.name}
				</button>
				<span className="typo-code text-text-primary font-semibold">
					.{field.name}
				</span>
				<span className="typo-code text-text-tertiary">: </span>
				<TypeLink type={field.type} onOpen={onOpen} />
			</div>
			<Description text={field.description} />
			{field.deprecationReason && (
				<p className="px-3 pb-2 typo-body-xs text-text-warning-primary">
					Deprecated: {field.deprecationReason}
				</p>
			)}
			{"args" in field && field.args.length > 0 && (
				<>
					<SectionTitle>Arguments ({args.length})</SectionTitle>
					{args.map((arg) => (
						<ArgumentRow key={arg.name} arg={arg} onOpen={onOpen} />
					))}
				</>
			)}
		</>
	);
}

function TypeMatches({
	schema,
	search,
	onOpen,
}: {
	schema: GraphQLSchema;
	search: string;
	onOpen: (target: DocsTarget) => void;
}) {
	const types = useMemo(
		() =>
			Object.values(schema.getTypeMap())
				.filter(
					(type) => !type.name.startsWith("__") && matches(type.name, search),
				)
				.sort((a, b) => a.name.length - b.name.length),
		[schema, search],
	);
	if (types.length === 0) return null;
	return (
		<>
			<SectionTitle>
				Types (
				{types.length > MAX_TYPE_MATCHES ? `first ${MAX_TYPE_MATCHES} of ` : ""}
				{types.length})
			</SectionTitle>
			{types.slice(0, MAX_TYPE_MATCHES).map((type) => (
				<div
					key={type.name}
					className="px-3 py-1 hover:bg-bg-secondary break-words"
				>
					<button
						type="button"
						className="typo-code text-text-link hover:underline cursor-pointer"
						onClick={() => onOpen({ type: type.name })}
					>
						{type.name}
					</button>
					<span className="ml-2 typo-body-xs text-text-tertiary">
						{kindLabel(type)}
					</span>
				</div>
			))}
		</>
	);
}

function pageTitle(target: DocsTarget | undefined, schema: GraphQLSchema) {
	if (!target) return schema.getQueryType()?.name ?? "Schema";
	return target.field ?? target.type;
}

/**
 * Schema documentation: the root query fields, then the types and fields the
 * user opens. `stack` is the navigation history; an empty stack is the root.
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
	const current = stack[stack.length - 1];
	const query = search.trim().toLowerCase();

	const open = (target: DocsTarget) => {
		setSearch("");
		onStackChange([...stack, target]);
	};
	const back = () => {
		setSearch("");
		onStackChange(stack.slice(0, -1));
	};

	const queryType = schema.getQueryType();
	const type = current ? schema.getType(current.type) : queryType;
	const field =
		current?.field &&
		type &&
		(isObjectType(type) || isInterfaceType(type) || isInputObjectType(type))
			? type.getFields()[current.field]
			: undefined;

	let content: ReactNode;
	if (!type || (current?.field && !field)) {
		content = (
			<div className="p-4 typo-body-xs text-text-tertiary">
				{current?.field ? `${current.type}.${current.field}` : current?.type} is
				not in the schema.
			</div>
		);
	} else if (field) {
		content = (
			<FieldPage parent={type} field={field} search={query} onOpen={open} />
		);
	} else if (!current) {
		content = (
			<>
				{query && <TypeMatches schema={schema} search={query} onOpen={open} />}
				<FieldsList type={type} search={query} onOpen={open} />
			</>
		);
	} else {
		content = <TypePage type={type} search={query} onOpen={open} />;
	}

	return (
		<div className="h-full flex flex-col overflow-hidden">
			<div className="flex-none h-10 border-b flex items-center gap-1 pr-3 pl-1 min-w-0">
				{stack.length > 0 && (
					<Button
						variant="ghost"
						size="small"
						onClick={back}
						aria-label="Back"
						className="shrink-0"
					>
						<ChevronLeft className="size-4" />
					</Button>
				)}
				<span
					className={`typo-label text-text-primary truncate ${stack.length > 0 ? "" : "pl-2"}`}
				>
					{pageTitle(current, schema)}
				</span>
			</div>
			<div className="flex-none h-10 border-b px-3 flex items-center">
				<input
					value={search}
					onChange={(event) => setSearch(event.target.value)}
					placeholder={
						current
							? field
								? "Search arguments..."
								: "Search fields..."
							: "Search fields and types..."
					}
					aria-label="Search the schema"
					className="w-full bg-transparent outline-none typo-body text-text-primary placeholder:text-text-tertiary"
				/>
			</div>
			<div className="flex-1 min-h-0 overflow-auto pb-2">{content}</div>
		</div>
	);
}
