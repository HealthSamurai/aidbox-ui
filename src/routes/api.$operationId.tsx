import { createFileRoute } from "@tanstack/react-router";
import { ApiOperationPage } from "../components/api-reference/operation-doc";

export const Route = createFileRoute("/api/$operationId")({
	loader: (cx) => ({ breadCrumb: cx.params.operationId }),
	component: RouteComponent,
});

function RouteComponent() {
	const { operationId } = Route.useParams();
	return <ApiOperationPage operationId={operationId} />;
}
