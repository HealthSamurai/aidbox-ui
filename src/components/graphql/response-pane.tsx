import {
	CodeEditor,
	CopyIcon,
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@health-samurai/react-components";
import { AlertCircle, Timer } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { HTTP_STATUS_CODES } from "../../shared/const";
import { SplitButton, type SplitDirection } from "../Split";
import { type GraphqlResponse, graphqlErrors } from "./request";

export type ResponseState =
	| { kind: "done"; response: GraphqlResponse }
	| { kind: "failed"; message: string }
	| { kind: "cancelled" };

function Placeholder({ title, text }: { title: string; text?: string }) {
	return (
		<div className="flex items-center justify-center h-full text-text-secondary bg-bg-secondary">
			<div className="text-center px-6">
				<div className="text-lg mb-2">{title}</div>
				{text && <div className="text-sm break-words">{text}</div>}
			</div>
		</div>
	);
}

function ResponseInfo({ response }: { response: GraphqlResponse }) {
	const errors = useMemo(() => graphqlErrors(response.body), [response.body]);
	const statusColor =
		response.status >= 400 ? "text-critical-default" : "text-green-500";
	return (
		<div className="flex items-center gap-3 min-w-0">
			{errors.length > 0 && (
				<Tooltip>
					<TooltipTrigger asChild>
						<span className="flex items-center gap-1 text-text-error-primary text-sm font-medium shrink-0">
							<AlertCircle className="size-4" />
							{errors.length} {errors.length === 1 ? "error" : "errors"}
						</span>
					</TooltipTrigger>
					<TooltipContent className="max-w-md">
						{errors.slice(0, 5).map((error, index) => (
							<div key={`${index}-${error.message}`} className="break-words">
								{error.message}
							</div>
						))}
						{errors.length > 5 && <div>and {errors.length - 5} more</div>}
					</TooltipContent>
				</Tooltip>
			)}
			<span className="flex font-medium items-center text-text-secondary text-sm min-w-0 shrink">
				<span className="shrink-0">Status:</span>
				<span className={`ml-1 ${statusColor} truncate`}>
					{response.status}{" "}
					<span className="hidden sm:inline">
						{response.statusText || HTTP_STATUS_CODES[response.status]}
					</span>
				</span>
			</span>
			<span className="flex items-center text-text-secondary text-sm shrink-0">
				<Timer className="size-4 mr-1" strokeWidth={1.5} />
				<span className="font-bold">{Math.round(response.duration)}</span>
				<span className="ml-1">ms</span>
			</span>
			<span className="flex items-center shrink-0 [&_svg]:size-4 text-text-secondary hover:text-text-primary">
				<CopyIcon text={response.body} tooltipText="Copy response" />
			</span>
		</div>
	);
}

function prettyJson(body: string) {
	try {
		return JSON.stringify(JSON.parse(body), null, 2);
	} catch {
		return body;
	}
}

export function ResponsePane({
	state,
	isRunning,
	split,
	onSplitChange,
}: {
	state: ResponseState | null;
	isRunning: boolean;
	split: SplitDirection;
	onSplitChange: (split: SplitDirection) => void;
}) {
	const body = useMemo(
		() => (state?.kind === "done" ? prettyJson(state.response.body) : ""),
		[state],
	);

	let content: ReactNode;
	if (isRunning) {
		content = <Placeholder title="Running..." text="Waiting for the server" />;
	} else if (!state) {
		content = (
			<Placeholder
				title="No response yet"
				text="Run a query to see the result"
			/>
		);
	} else if (state.kind === "cancelled") {
		content = <Placeholder title="Request cancelled" />;
	} else if (state.kind === "failed") {
		content = <Placeholder title="Request failed" text={state.message} />;
	} else {
		content = <CodeEditor readOnly currentValue={body} mode="json" />;
	}

	return (
		<div className="flex flex-col h-full min-w-0">
			<div className="flex items-center justify-between gap-2 bg-bg-secondary px-4 h-10 border-b">
				<span className="typo-label text-text-secondary">Response</span>
				<div className="flex items-center gap-1 min-w-0">
					{state?.kind === "done" && !isRunning && (
						<ResponseInfo response={state.response} />
					)}
					<SplitButton direction={split} onChange={onSplitChange} />
				</div>
			</div>
			<div className="flex-1 min-h-0 overflow-hidden">{content}</div>
		</div>
	);
}
