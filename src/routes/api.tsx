import { createFileRoute, Outlet } from "@tanstack/react-router";

const TITLE = "API reference";

export const Route = createFileRoute("/api")({
	staticData: { title: TITLE },
	loader: () => ({ breadCrumb: TITLE }),
	component: () => <Outlet />,
});
