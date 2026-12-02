import { Loader2, Play } from "lucide-react";
import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";

/** The cell header's right side, where a panel puts its actions. */
export const CellActionsSlot = createContext<HTMLElement | null>(null);

/** Renders the children in the cell header, next to its other actions. */
export function CellActions({ children }: { children: ReactNode }) {
	const slot = useContext(CellActionsSlot);
	return slot ? createPortal(children, slot) : null;
}

/** The cell's main action, styled as the Run of the other cells. */
export function RunButton({
	label,
	runningLabel,
	running,
	disabled,
	onClick,
}: {
	label: string;
	runningLabel: string;
	running: boolean;
	disabled?: boolean;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			disabled={running || disabled}
			onClick={onClick}
			className="flex items-center gap-2 text-text-info-primary typo-body uppercase hover:text-text-info-secondary disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
		>
			{running ? (
				<Loader2 className="size-4 animate-spin" />
			) : (
				<Play className="size-4 fill-current" />
			)}
			{running ? runningLabel : label}
		</button>
	);
}
