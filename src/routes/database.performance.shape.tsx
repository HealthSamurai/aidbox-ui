import { createFileRoute } from "@tanstack/react-router";
import { formatShape } from "../components/database/performance/shape";
import { ShapePage } from "../components/database/performance/shape-page";

type ShapeSearch = { rt: string; params: string[] };

export const Route = createFileRoute("/database/performance/shape")({
	validateSearch: (search: Record<string, unknown>): ShapeSearch => ({
		rt: typeof search.rt === "string" ? search.rt : "",
		params: Array.isArray(search.params)
			? search.params.filter((p): p is string => typeof p === "string")
			: [],
	}),
	loaderDeps: ({ search }) => search,
	loader: ({ deps }) => ({ breadCrumb: formatShape(deps.rt, deps.params) }),
	component: RouteComponent,
});

function RouteComponent() {
	const { rt, params } = Route.useSearch();
	return <ShapePage resourceType={rt} params={params} />;
}
