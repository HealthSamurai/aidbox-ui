import { createFileRoute } from "@tanstack/react-router";
import { GraphqlConsolePage } from "../components/graphql/page";

const TITLE = "GraphQL console";

export const Route = createFileRoute("/graphql")({
	staticData: { title: TITLE },
	loader: () => ({ breadCrumb: TITLE }),
	component: GraphqlConsolePage,
});
