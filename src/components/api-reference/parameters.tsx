import { Skeleton } from "@health-samurai/react-components";
import type { ReactNode } from "react";
import type { OperationParameter } from "./api";
import { PATH_PARAMS, WILDCARD_PARAM_DOC } from "./catalog";
import { Markdown } from "./markdown";
import { type ApiVariant, paramLabel } from "./model";
import { pathParams } from "./request";

/** A group of parameters under a small heading: Path, Query, Body. */
export function ParamGroup({
	title,
	note,
	children,
}: {
	title: string;
	note?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className="flex flex-col">
			<div className="flex flex-wrap items-baseline gap-x-2 pb-1">
				<h3 className="typo-label-xs text-text-secondary">{title}</h3>
				{note ? (
					<span className="typo-body-xs text-text-tertiary">{note}</span>
				) : null}
			</div>
			<div className="flex flex-col divide-y divide-border-default">
				{children}
			</div>
		</div>
	);
}

/** One parameter: name, type, whether it's required, and what it's for. */
function ParamRow({
	name,
	type,
	required,
	cardinality,
	children,
	nested,
}: {
	name: string;
	type?: string;
	required?: boolean;
	cardinality?: string;
	children?: ReactNode;
	nested?: ReactNode;
}) {
	return (
		<div className="py-3">
			<div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
				<code className="typo-code font-medium text-text-primary">{name}</code>
				{type ? (
					<span className="font-(family-name:--font-family-mono) text-xs text-text-secondary">
						{type}
					</span>
				) : null}
				{cardinality ? (
					<span className="font-(family-name:--font-family-mono) text-xs text-text-tertiary">
						{cardinality}
					</span>
				) : null}
				{required ? (
					<span className="typo-body-xs text-text-warning-primary">
						required
					</span>
				) : null}
			</div>
			{children ? (
				<div className="mt-1 typo-body text-text-secondary">{children}</div>
			) : null}
			{nested ? (
				<div className="mt-2 ml-0.5 border-l border-border-primary pl-4">
					{nested}
				</div>
			) : null}
		</div>
	);
}

/** The parameters in the path of the route. */
export function PathParameterRows({ variant }: { variant: ApiVariant }) {
	return pathParams(variant.route).map((param) => (
		<ParamRow key={param.name} name={paramLabel(param.name)} required>
			{PATH_PARAMS[param.name] ?? (param.wildcard ? WILDCARD_PARAM_DOC : null)}
		</ParamRow>
	));
}

function typeOf(parameter: OperationParameter): string | undefined {
	if (parameter.part && parameter.part.length > 0) return undefined;
	const type = parameter.type ?? "";
	if (parameter.searchType) return `${type} (${parameter.searchType})`;
	const profiles = (parameter.targetProfile ?? []).map(
		(profile) => profile.split("/").at(-1) ?? profile,
	);
	if (profiles.length > 0) return `${type}(${profiles.join(" | ")})`;
	return type || undefined;
}

/** `0..*` or `1..*` when the parameter repeats; single values need none. */
function repeats(parameter: OperationParameter): string | undefined {
	return parameter.max === "1" || parameter.max === "0"
		? undefined
		: `${parameter.min}..${parameter.max}`;
}

/** Parameters of an OperationDefinition, with their parts nested. */
export function DefinitionParameterRows({
	parameters,
}: {
	parameters: OperationParameter[];
}) {
	return parameters.map((parameter) => (
		<ParamRow
			key={parameter.name}
			name={parameter.name}
			type={typeOf(parameter)}
			cardinality={repeats(parameter)}
			required={parameter.min > 0}
			nested={
				parameter.part && parameter.part.length > 0 ? (
					<div className="flex flex-col divide-y divide-border-default">
						<DefinitionParameterRows parameters={parameter.part} />
					</div>
				) : undefined
			}
		>
			{parameter.documentation ? (
				<Markdown text={parameter.documentation} />
			) : null}
		</ParamRow>
	));
}

export function ParameterSkeleton() {
	return (
		<div className="flex flex-col gap-3 py-3" aria-busy="true">
			<Skeleton className="h-5 w-1/4" />
			<Skeleton className="h-4 w-3/4" />
			<Skeleton className="h-5 w-1/5" />
			<Skeleton className="h-4 w-2/3" />
		</div>
	);
}
