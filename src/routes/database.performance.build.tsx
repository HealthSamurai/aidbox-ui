import { createFileRoute } from "@tanstack/react-router";
import { BuildPage } from "../components/database/performance/build-page";

export const Route = createFileRoute("/database/performance/build")({
	validateSearch: (search: Record<string, unknown>): { index: string } => ({
		index: typeof search.index === "string" ? search.index : "",
	}),
	loaderDeps: ({ search }) => search,
	loader: ({ deps }) => ({ breadCrumb: deps.index }),
	component: RouteComponent,
});

function RouteComponent() {
	const { index } = Route.useSearch();
	return <BuildPage index={index} />;
}
