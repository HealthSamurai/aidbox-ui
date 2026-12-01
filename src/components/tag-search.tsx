import { IconButton } from "@health-samurai/react-components";
import { Search, X } from "lucide-react";
import type * as React from "react";
import { parseQuery, tagSlug } from "../utils/tag-search";

const CHIP_STYLE = "bg-blue-50 text-text-info-primary";

/** A `#tag` of a list item; a click filters the list by it. */
export function TagBadge({
	text,
	onClick,
}: {
	text: string;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			onClick={(e) => {
				e.preventDefault();
				e.stopPropagation();
				onClick();
			}}
			className="shrink-0 text-[11px] leading-4 normal-case whitespace-nowrap cursor-pointer hover:underline text-text-info-primary"
		>
			#{text}
		</button>
	);
}

/**
 * A search box with `#tag` chips. Backspace in the empty box removes the last
 * chip.
 */
export function TagSearchBar({
	chips,
	textPart,
	placeholder,
	inputRef,
	onTextChange,
	onRemoveChip,
	onClear,
	onInputKeyDown,
}: {
	chips: string[];
	textPart: string;
	placeholder: string;
	inputRef: React.Ref<HTMLInputElement>;
	onTextChange: (next: string) => void;
	onRemoveChip: (slug: string) => void;
	onClear: () => void;
	onInputKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}) {
	return (
		<div className="flex flex-1 items-center gap-2 min-h-9 px-3 py-1 rounded-lg border border-border-primary bg-bg-primary flex-wrap">
			<Search className="size-4 text-text-tertiary shrink-0" />
			{chips.map((chip) => (
				<button
					key={chip}
					type="button"
					aria-label={`Remove tag ${chip}`}
					onClick={() => onRemoveChip(chip)}
					className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] leading-4 whitespace-nowrap cursor-pointer ${CHIP_STYLE}`}
				>
					#{chip}
					<X className="size-3 opacity-70" />
				</button>
			))}
			<input
				ref={inputRef}
				value={textPart}
				onChange={(e) => onTextChange(e.target.value)}
				onKeyDown={(e) => {
					const last = chips[chips.length - 1];
					if (e.key === "Backspace" && textPart === "" && last) {
						e.preventDefault();
						onRemoveChip(last);
						return;
					}
					onInputKeyDown?.(e);
				}}
				placeholder={chips.length === 0 ? placeholder : ""}
				className="flex-1 min-w-[80px] bg-transparent outline-none typo-body text-text-primary placeholder:text-text-tertiary"
			/>
			{(chips.length > 0 || textPart.length > 0) && (
				<IconButton
					variant="link"
					aria-label="Clear"
					onClick={onClear}
					icon={<X />}
				/>
			)}
		</div>
	);
}

/**
 * Tags typed into the search box: `#tag` becomes a chip once a space follows
 * it. Returns the chips with the new ones and the text left, or `undefined`
 * when no tag is finished.
 */
export function takeTypedTags(
	next: string,
	chips: string[],
): { chips: string[]; text: string } | undefined {
	// The last token without a trailing space is still being typed.
	let toParse = next;
	let tail = "";
	if (!/\s$/.test(next)) {
		const m = next.match(/^(.*\s)(\S*)$/);
		if (m) {
			toParse = m[1] ?? "";
			tail = m[2] ?? "";
		} else {
			toParse = "";
			tail = next;
		}
	}
	const parsed = parseQuery(toParse);
	if (parsed.chips.length === 0) return undefined;
	const seen = new Set(chips.map(tagSlug));
	const extra: string[] = [];
	for (const c of parsed.chips) {
		const s = tagSlug(c);
		if (!seen.has(s)) {
			extra.push(c);
			seen.add(s);
		}
	}
	return {
		chips: [...chips, ...extra],
		text: [parsed.text, tail].filter(Boolean).join(" "),
	};
}
