import { createFileRoute, redirect } from "@tanstack/react-router";

// The Performance overview is a tab of the Database page; this path only exists for the breadcrumb.
export const Route = createFileRoute("/database/performance/")({
	beforeLoad: () => {
		throw redirect({ to: "/database", search: { tab: "performance" } });
	},
});
