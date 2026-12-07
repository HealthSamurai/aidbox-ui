import { createContext, type ReactNode, useContext } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type Props = { children?: ReactNode };

/**
 * Where the relative links of FHIR Markdown lead: the specification or the IG
 * the text comes from. HL7 writes `[OperationOutcome](operationoutcome.html)`,
 * which would otherwise open a page of the UI.
 */
export const MarkdownLinkBase = createContext<string | undefined>(undefined);

function resolveHref(
	href: string | undefined,
	base: string | undefined,
): string | undefined {
	if (!href || !base || href.startsWith("#")) return href;
	if (/^[a-z][a-z\d+.-]*:/i.test(href)) return href;
	try {
		return new URL(href, base).href;
	} catch {
		return href;
	}
}

function MarkdownLink({ href, children }: Props & { href?: string }) {
	const base = useContext(MarkdownLinkBase);
	return (
		<a
			href={resolveHref(href, base)}
			target="_blank"
			rel="noopener noreferrer"
			className="text-text-link hover:underline"
		>
			{children}
		</a>
	);
}

const COMPONENTS = {
	p: ({ children }: Props) => (
		<p className="my-1.5 first:mt-0 last:mb-0">{children}</p>
	),
	ul: ({ children }: Props) => (
		<ul className="list-disc list-outside pl-5 my-1.5 space-y-0.5">
			{children}
		</ul>
	),
	ol: ({ children }: Props) => (
		<ol className="list-decimal list-outside pl-5 my-1.5 space-y-0.5">
			{children}
		</ol>
	),
	a: MarkdownLink,
	code: ({ children }: Props) => (
		<code className="px-1 py-0.5 rounded bg-bg-tertiary font-(family-name:--font-family-mono) text-[0.85em]">
			{children}
		</code>
	),
	pre: ({ children }: Props) => (
		<pre className="my-2 p-3 rounded border border-border-secondary bg-bg-secondary overflow-x-auto [&_code]:bg-transparent [&_code]:p-0">
			{children}
		</pre>
	),
	h1: ({ children }: Props) => (
		<p className="my-1.5 font-semibold">{children}</p>
	),
	h2: ({ children }: Props) => (
		<p className="my-1.5 font-semibold">{children}</p>
	),
	h3: ({ children }: Props) => (
		<p className="my-1.5 font-semibold">{children}</p>
	),
	table: ({ children }: Props) => (
		<div className="my-2 overflow-x-auto">
			<table className="border-collapse [&_td]:border [&_th]:border [&_td]:border-border-secondary [&_th]:border-border-secondary [&_td]:px-2 [&_th]:px-2 [&_td]:py-1 [&_th]:py-1">
				{children}
			</table>
		</div>
	),
};

/** Markdown from FHIR definitions: descriptions and parameter docs. */
export function Markdown({
	text,
	className,
}: {
	text: string;
	className?: string;
}) {
	return (
		<div className={className}>
			<ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
				{text}
			</ReactMarkdown>
		</div>
	);
}
