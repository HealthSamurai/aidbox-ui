import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/database/performance")({
	loader: () => ({ breadCrumb: "Performance" }),
	component: () => <Outlet />,
});
