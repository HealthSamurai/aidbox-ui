import { CopyIcon, cn } from "@health-samurai/react-components";
import type { ReactNode } from "react";
import { methodColors } from "../rest/active-tabs";
import { type HttpMethod, type PathSegment, paramLabel } from "./model";

/**
 * The method as the REST console shows it. Its `typo-label-xs` sets the size
 * and line height, so callers align it with `items-baseline`, not `leading-*`.
 */
export function MethodLabel({ method }: { method: HttpMethod }) {
	return <span className={`shrink-0 ${methodColors[method]}`}>{method}</span>;
}

const METHOD_TINTS: Record<HttpMethod, string> = {
	GET: "bg-utility-green/10",
	POST: "bg-utility-yellow/10",
	PUT: "bg-utility-blue/10",
	PATCH: "bg-utility-violet/10",
	DELETE: "bg-utility-red/10",
};

/** The method in its color on a tint of it, centered in a 28px box. */
export function MethodBadge({ method }: { method: HttpMethod }) {
	return (
		<span
			className={cn(
				"inline-flex h-7 shrink-0 items-center rounded-md px-2",
				methodColors[method],
				METHOD_TINTS[method],
			)}
		>
			{method}
		</span>
	);
}

/** The segments of a path, each keyed by the path up to it. */
export function keyedSegments(
	segments: PathSegment[],
): { key: string; segment: PathSegment }[] {
	let prefix = "";
	return segments.map((segment) => {
		prefix = `${prefix}/${segment.kind === "literal" ? segment.value : `{${segment.name}}`}`;
		return { key: prefix, segment };
	});
}

/** A path with its parameters dimmed: `/fhir/{resource-type}`. */
export function PathText({
	segments,
	className,
}: {
	segments: PathSegment[];
	className?: string;
}) {
	if (segments.length === 0) return <span className={className}>/</span>;
	return (
		<span className={className}>
			{keyedSegments(segments).map(({ key, segment }) => (
				<span key={key}>
					/
					{segment.kind === "param" ? (
						<span className="text-text-tertiary">{`{${paramLabel(segment.name)}}`}</span>
					) : (
						segment.value
					)}
				</span>
			))}
		</span>
	);
}

/**
 * The side inset of the operation page's text outside its cards: a card's
 * padding (`px-4`) and border, so the text lines up with the text inside.
 */
export const TEXT_INSET = "px-[calc(1rem+1px)]";

/** `TEXT_INSET` on the left only: buttons at the right end line up with a card's edge. */
export const TEXT_INSET_LEFT = "pl-[calc(1rem+1px)]";

/** A part of the operation page: a heading and content, inset as text. */
export function Section({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) {
	return (
		<section className={cn("flex flex-col gap-4", TEXT_INSET)}>
			<h2 className="typo-label text-text-primary">{title}</h2>
			{children}
		</section>
	);
}

/**
 * A code in running text: a resource type, a canonical URL. Long URLs break
 * anywhere to fit.
 */
export function Mono({ children }: { children: ReactNode }) {
	return (
		<span className="break-all font-(family-name:--font-family-mono)">
			{children}
		</span>
	);
}

/** The kit's copy button at the size of the text around it. */
export function CopyButton({ text, label }: { text: string; label: string }) {
	return (
		<span className="inline-flex shrink-0 text-text-tertiary hover:text-text-primary [&_svg]:size-4">
			<CopyIcon text={text} tooltipText={label} />
		</span>
	);
}
