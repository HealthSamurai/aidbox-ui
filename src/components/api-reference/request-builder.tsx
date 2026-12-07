import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@health-samurai/react-components";
import { Link } from "@tanstack/react-router";
import { SquareTerminal } from "lucide-react";
import { useResourceTypes } from "../../api/database";
import { getAidboxBaseURL } from "../../utils";
import { addRestConsoleTab } from "../rest/open-in-rest-console";
import type { OperationDefinition } from "./api";
import type { ApiOperation, ApiRoute, ApiVariant } from "./model";
import { CopyButton, MethodBadge, PathText } from "./parts";
import {
	bodyTemplate,
	fillPath,
	fillQuery,
	requiredQueryParams,
} from "./request";

/** The request to start from, with `{name}` in place of each parameter. */
export interface RequestTemplate {
	route: ApiRoute;
	/** The path with the required query parameters. */
	path: string;
	url: string;
	/** A body to start from, for methods that take one. */
	body: string | undefined;
}

export function useRequestTemplate(
	operation: ApiOperation,
	endpoint: ApiVariant,
	definition: OperationDefinition | undefined,
): RequestTemplate {
	const resourceTypes = new Set(useResourceTypes().data ?? []);
	const route = endpoint.route;
	const path =
		fillPath(route.segments, {}) +
		fillQuery(requiredQueryParams(route.method, definition), {});
	return {
		route,
		path,
		url: `${getAidboxBaseURL()}${path}`,
		body: bodyTemplate(operation, route.method, {}, definition, (type) =>
			resourceTypes.has(type),
		),
	};
}

/**
 * The method and the path as the list shows them, parameters dimmed: the
 * heading of the operation's page. The REST console icon is a link; a click,
 * also with Cmd, Ctrl or the middle button, first adds the request as a
 * console tab. The console keeps its tabs in localStorage, so a new browser
 * tab opens with it too.
 */
export function RequestLine({ request }: { request: RequestTemplate }) {
	const { route, path, body } = request;
	const addTab = () => addRestConsoleTab({ method: route.method, path, body });
	return (
		<div className="flex items-start gap-3 rounded-xl border border-border-primary bg-bg-primary px-4 py-2.5">
			<span className="flex h-8 items-center">
				<MethodBadge method={route.method} />
			</span>
			<h1 className="min-w-0 flex-1 break-all py-0.5 font-(family-name:--font-family-mono) text-[17px] leading-7 text-text-primary">
				<PathText segments={route.segments} />
			</h1>
			<div className="flex h-8 shrink-0 items-center gap-3">
				<CopyButton text={request.url} label="Copy URL" />
				<Tooltip>
					<TooltipTrigger asChild>
						<Link
							to="/rest"
							aria-label="Open in REST console"
							onClick={addTab}
							onAuxClick={(event) => {
								if (event.button === 1) addTab();
							}}
							className="inline-flex text-text-tertiary transition-colors hover:text-text-primary [&_svg]:size-4"
						>
							<SquareTerminal />
						</Link>
					</TooltipTrigger>
					<TooltipContent>Open in REST console</TooltipContent>
				</Tooltip>
			</div>
		</div>
	);
}
