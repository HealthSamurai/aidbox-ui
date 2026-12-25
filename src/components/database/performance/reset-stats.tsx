import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	Button,
} from "@health-samurai/react-components";
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { useResetShapeStats } from "../../../api/performance";
import { onMutationError } from "../../../api/utils";
import type { SearchParamShape } from "../../SearchParameter/types";
import { formatShape } from "./shape";

/**
 * Deletes the statistics of exactly the given search shapes, after a confirmation.
 * The mean time of a shape covers every call since the last reset, so without this
 * it keeps showing the time from before the index.
 */
export function ResetStats({ shapes }: { shapes: SearchParamShape[] }) {
	const [confirming, setConfirming] = useState(false);
	const reset = useResetShapeStats();
	const label =
		shapes.length > 1
			? "Reset statistics for these searches"
			: "Reset statistics for this search";
	return (
		<div className="mt-4 flex items-center gap-3">
			<Button
				variant="secondary"
				danger
				disabled={shapes.length === 0 || reset.isPending}
				onClick={() => setConfirming(true)}
			>
				<RotateCcw className="size-4" />
				{reset.isPending ? "Resetting…" : label}
			</Button>
			<span className="text-text-secondary">
				Slow searches then show the time with the index, for every user.
			</span>
			<AlertDialog open={confirming} onOpenChange={setConfirming}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Reset search statistics</AlertDialogTitle>
					</AlertDialogHeader>
					<AlertDialogDescription>
						Aidbox will delete the accumulated calls and times of{" "}
						<span className="font-mono text-text-primary">
							{shapes
								.map((s) => formatShape(s.resource_type, s.search_params))
								.join(", ")}
						</span>
						. They start from zero for every user, on this tab and on Search
						params stats, and cannot be restored. The "Before" numbers of an
						index build stay on its page: they are kept in this browser.
					</AlertDialogDescription>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							variant="primary"
							danger
							onClick={() => reset.mutate(shapes, { onError: onMutationError })}
						>
							Reset statistics
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
