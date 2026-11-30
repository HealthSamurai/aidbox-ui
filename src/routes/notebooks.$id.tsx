import { createFileRoute } from "@tanstack/react-router";
import { NotebookViewPage } from "../components/notebook-view";

// The page lives in a component module: notebook-editor imports its cell views,
// and exports of a route file stay in the entry chunk instead of being split.
const validateSearch = (search: { path?: unknown }): { path?: string } => {
	if (typeof search.path === "string" && search.path.length > 0)
		return { path: search.path };
	return {};
};

export const Route = createFileRoute("/notebooks/$id")({
	staticData: { title: "Notebook" },
	loader: ({ params }) => ({ breadCrumb: params.id }),
	component: NotebookViewPage,
	validateSearch,
});
