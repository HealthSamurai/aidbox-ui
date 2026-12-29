import {
	Button,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	IconButton,
	Textarea,
	toast,
} from "@health-samurai/react-components";
import { useMutation } from "@tanstack/react-query";
import { useMatches } from "@tanstack/react-router";
import { X } from "lucide-react";
import { useState } from "react";
import { useAidboxClient } from "../AidboxClient";
import { defaultToastPlacement } from "../components/config";
import { generateId } from "../utils";

const SURVEY_ID = "01a2bd65-6c9d-0000-2ab8-9a76cbdeb114";

export function BugReportDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const client = useAidboxClient();
	const route = useMatches({ select: (matches) => matches.at(-1)?.fullPath });
	const [text, setText] = useState("");

	const mutation = useMutation({
		mutationFn: async () => {
			const { response } = await client.rawRequest({
				method: "POST",
				url: "/api/usage-stats/track-events",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify([
					{
						event: {
							"event-name": "survey sent",
							timestamp: new Date().toISOString(),
							$survey_id: SURVEY_ID,
							$survey_response: text.trim(),
							$survey_submission_id: generateId(),
							$survey_completed: true,
							route,
						},
					},
				]),
			});
			if (!response.ok) throw new Error("Failed to send the bug report");
		},
		onSuccess: () => {
			setText("");
			onOpenChange(false);
			toast.success(
				"Thank you, we received your report",
				defaultToastPlacement,
			);
		},
	});

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent showCloseButton={false} className="gap-0 p-0">
				<DialogHeader className="flex-row items-center justify-between border-b px-6 py-4">
					<DialogTitle>Report a problem in Aidbox UI</DialogTitle>
					<IconButton
						aria-label="Close"
						icon={<X />}
						onClick={() => onOpenChange(false)}
					/>
				</DialogHeader>
				<div className="flex flex-col gap-2 px-6 py-4">
					<Textarea
						autoFocus
						aria-label="Problem description"
						placeholder="What did you do, and what went wrong?"
						className="min-h-32"
						maxLength={2000}
						value={text}
						onChange={(e) => setText(e.target.value)}
					/>
					<DialogDescription className="text-xs">
						Don't include sensitive data. Sent with license ID, instance name,
						version, and page. Need a reply? Ask in the{" "}
						<a
							href="https://connect.health-samurai.io"
							target="_blank"
							rel="noopener"
							className="underline"
						>
							community
						</a>
						.
					</DialogDescription>
					{mutation.isError && (
						<p className="text-text-error-primary text-sm">
							Couldn't send the report. Please write to us in the community.
						</p>
					)}
				</div>
				<DialogFooter className="border-t px-6 py-4">
					<Button variant="secondary" onClick={() => onOpenChange(false)}>
						Cancel
					</Button>
					<Button
						variant="primary"
						disabled={!text.trim() || mutation.isPending}
						onClick={() => mutation.mutate()}
					>
						Send
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
