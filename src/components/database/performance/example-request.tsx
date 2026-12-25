import { Button, Input } from "@health-samurai/react-components";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ExternalLink, Search } from "lucide-react";
import { useState } from "react";
import {
	PERFORMANCE_KEY,
	useSampleResource,
	useSearchParamDefs,
} from "../../../api/performance";
import { useLocalStorage } from "../../../hooks/useLocalStorage";
import { REST_CONSOLE_TABS_KEY } from "../../../shared/const";
import { generateId } from "../../../utils";
import { DEFAULT_TAB, type Tab } from "../../rest/active-tabs";
import { exampleValue } from "./example-value";
import { parseShapeKey } from "./shape";

export type ShapeRef = { resourceType: string; params: string[] };

/** Real values for the shape's parameters, read from one stored resource of the type. */
function useExampleValues({ resourceType, params }: ShapeRef) {
	const defs = useSearchParamDefs(resourceType).data;
	const sample = useSampleResource(resourceType).data;
	return useQuery({
		queryKey: [...PERFORMANCE_KEY, "example-values", resourceType, params],
		enabled: !!defs && !!sample,
		staleTime: Number.POSITIVE_INFINITY,
		queryFn: async () => {
			const entries = await Promise.all(
				params.map(async (key) => {
					const def = defs?.[parseShapeKey(key).code ?? ""];
					const value = def && sample ? await exampleValue(sample, def) : "";
					return [key, value] as const;
				}),
			);
			return Object.fromEntries(entries);
		},
	});
}

/** Keeps `/`, `:`, `|` and `,` readable: they are part of FHIR search values. */
const encodeValue = (value: string) =>
	encodeURIComponent(value).replace(/%(2F|3A|7C|2C)/g, (code) =>
		decodeURIComponent(code),
	);

export type ExampleRequestState = {
	valueFor: (key: string) => string;
	setValue: (key: string, value: string) => void;
	/** Every parameter has a value, so the request can be run. */
	complete: boolean;
	searchPath: string;
};

/**
 * The example request of a shape: statistics keep parameter names only,
 * so values come from a stored resource until the user edits them.
 */
export function useExampleRequest(shape: ShapeRef): ExampleRequestState {
	const exampleValues = useExampleValues(shape).data;
	const [edited, setEdited] = useState<Record<string, string>>({});
	const valueFor = (key: string) => edited[key] ?? exampleValues?.[key] ?? "";
	const query = shape.params
		.map((key) => `${key}=${encodeValue(valueFor(key))}`)
		.join("&");
	return {
		valueFor,
		setValue: (key, value) => setEdited((prev) => ({ ...prev, [key]: value })),
		complete: shape.params.every((key) => valueFor(key) !== ""),
		searchPath: `/fhir/${shape.resourceType}?${query}`,
	};
}

function useOpenInRestConsole() {
	const navigate = useNavigate();
	const [, setTabs] = useLocalStorage<Tab[]>({
		key: REST_CONSOLE_TABS_KEY,
		getInitialValueInEffect: false,
		defaultValue: [DEFAULT_TAB],
	});
	return (path: string) => {
		setTabs((tabs) => [
			...tabs.map((t) => ({ ...t, selected: false })),
			{ ...DEFAULT_TAB, id: generateId(), path, name: `GET ${path}` },
		]);
		navigate({ to: "/rest" });
	};
}

export function ExampleRequest({
	shape,
	request,
	explaining,
	onExplain,
}: {
	shape: ShapeRef;
	request: ExampleRequestState;
	explaining: boolean;
	onExplain: () => void;
}) {
	const openInRestConsole = useOpenInRestConsole();
	return (
		<>
			<p className="text-text-secondary mb-3">
				Statistics keep parameter names only. Values are taken from a stored{" "}
				{shape.resourceType} where possible; change them to match a real
				request.
			</p>
			<div className="flex flex-wrap items-center gap-2 font-mono">
				<span>GET /fhir/{shape.resourceType}?</span>
				{shape.params.map((key, i) => (
					<div key={key} className="flex items-center gap-2">
						<span>
							{i > 0 && "&"}
							{key}=
						</span>
						<div className="w-56">
							<Input
								className="font-mono"
								placeholder="value"
								value={request.valueFor(key)}
								onChange={(e) => request.setValue(key, e.target.value)}
							/>
						</div>
					</div>
				))}
			</div>
			<div className="flex items-center gap-2 mt-4">
				<Button
					variant="primary"
					disabled={!request.complete || explaining}
					onClick={onExplain}
				>
					<Search className="size-4" />
					{explaining ? "Running…" : "Why is it slow?"}
				</Button>
				<Button
					variant="secondary"
					disabled={!request.complete}
					onClick={() => openInRestConsole(request.searchPath)}
				>
					<ExternalLink className="size-4" />
					Open in REST Console
				</Button>
				{!request.complete && (
					<span className="text-text-secondary">
						Fill in every value to run the request.
					</span>
				)}
			</div>
		</>
	);
}
