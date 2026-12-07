import {
	CodeEditor,
	CopyIcon,
	Tabs,
	TabsList,
	TabsTrigger,
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@health-samurai/react-components";
import { AlertCircle, Timer } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { HTTP_STATUS_CODES } from "../../shared/const";
import { SplitButton, type SplitDirection } from "../Split";
import type { ResponseTab } from "./active-tabs";
import { FullscreenToggle } from "./fullscreen-toggle";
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

/** What a response tab shows, as in the REST console. */
function tabContent(
	response: GraphqlResponse,
	tab: ResponseTab,
): { text: string; mode: "json" | "http" } {
	switch (tab) {
		case "headers":
			return { text: JSON.stringify(response.headers, null, 2), mode: "json" };
		case "raw": {
			const headers = Object.entries(response.headers)
				.map(([name, value]) => `${name}: ${value}`)
				.join("\n");
			return {
				text: `HTTP/1.1 ${response.status} ${response.statusText}\n${headers}\n\n${response.body}`,
				mode: "http",
			};
		}
		default:
			return { text: prettyJson(response.body), mode: "json" };
	}
}

export function ResponsePane({
	state,
	isRunning,
	split,
	onSplitChange,
	tab,
	onTabChange,
	maximized,
	onMaximizedChange,
}: {
	state: ResponseState | null;
	isRunning: boolean;
	split: SplitDirection;
	onSplitChange: (split: SplitDirection) => void;
	tab: ResponseTab;
	onTabChange: (tab: ResponseTab) => void;
	maximized: boolean;
	onMaximizedChange: (maximized: boolean) => void;
}) {
	const response = state?.kind === "done" ? state.response : null;
	const shown = useMemo(
		() => (response ? tabContent(response, tab) : null),
		[response, tab],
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
	} else if (shown) {
		content = (
			<CodeEditor
				key={tab}
				readOnly
				currentValue={shown.text}
				mode={shown.mode}
			/>
		);
	}

	return (
		<Tabs
			value={tab}
			onValueChange={(value) => onTabChange(value as ResponseTab)}
			className="min-w-0"
		>
			<div className="flex items-center justify-between gap-2 flex-none bg-bg-secondary px-4 h-10 border-b">
				<div className="flex items-center">
					<span className="typo-label text-text-secondary w-20">Response:</span>
					<TabsList>
						<TabsTrigger value="body">Body</TabsTrigger>
						<TabsTrigger value="headers">Headers</TabsTrigger>
						<TabsTrigger value="raw">Raw</TabsTrigger>
					</TabsList>
				</div>
				<div className="flex items-center gap-1 min-w-0">
					{response && !isRunning && <ResponseInfo response={response} />}
					{!maximized && (
						<SplitButton direction={split} onChange={onSplitChange} />
					)}
					<FullscreenToggle
						maximized={maximized}
						onToggle={onMaximizedChange}
					/>
				</div>
			</div>
			<div className="flex-1 min-h-0 overflow-hidden">{content}</div>
		</Tabs>
	);
}
