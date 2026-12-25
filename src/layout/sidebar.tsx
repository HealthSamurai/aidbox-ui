import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupContent,
	SidebarMenu,
	SidebarMenuBadge,
	SidebarMenuButton,
	SidebarMenuItem,
	useSidebar,
} from "@health-samurai/react-components";
import { Link, useRouterState } from "@tanstack/react-router";
import {
	ChartNoAxesCombined,
	ClipboardCheck,
	Columns3Cog,
	Database,
	ListChecks,
	Notebook,
	Package,
	PanelLeftClose,
	PanelLeftOpen,
	Settings,
	ShieldUser,
	SquareTerminal,
} from "lucide-react";
import { useEffect } from "react";
import { useAuditLogEnabled } from "../components/AuditEvents/api";
import {
	ReviewBadgeDot,
	ReviewBadgeTag,
} from "../components/access-policy-review/labels";
import { useAccessPolicyReview } from "../components/access-policy-review/use-review";
import { useBoxInfo } from "../components/settings/api";
import { UI_BASE_PATH } from "../shared/const";
import type { SidebarMode } from "../shared/types";
import { DatabaseIcon } from "./database-icon";
import { GraphqlIcon } from "./graphql-icon";

const mainMenuItems: {
	link: React.JSX.Element;
	url: string;
	title: string;
	key?: string;
}[] = [
	{
		url: "/resource",
		title: "Resource browser",
		link: (
			<Link to="/resource" search={{ q: undefined }}>
				<Columns3Cog />
				Resource browser
			</Link>
		),
	},
	{
		url: "/rest",
		title: "REST console",
		link: (
			<Link to="/rest">
				<SquareTerminal />
				REST console
			</Link>
		),
	},
	{
		url: "/graphql",
		title: "GraphQL",
		link: (
			<Link to="/graphql">
				<GraphqlIcon />
				GraphQL
			</Link>
		),
	},
	{
		url: "/db-console",
		title: "SQL console",
		link: (
			<Link to="/db-console" search={{ query: undefined }}>
				<Database />
				SQL console
			</Link>
		),
	},
	{
		url: "/database",
		title: "Database",
		link: (
			<Link to="/database">
				<DatabaseIcon />
				Database
			</Link>
		),
	},
	{
		url: "/analytics",
		title: "Analytics",
		link: (
			<Link to="/analytics">
				<ChartNoAxesCombined />
				Analytics
			</Link>
		),
	},
	{
		url: "/notebooks",
		title: "Notebooks",
		link: (
			<Link to="/notebooks">
				<Notebook />
				Notebooks
			</Link>
		),
	},
	{
		url: "/ig",
		title: "FHIR packages",
		link: (
			<Link to="/ig" search={{ q: undefined, tags: undefined }}>
				<Package />
				FHIR packages
			</Link>
		),
	},
	{
		url: "/forms",
		title: "Forms",
		link: (
			<Link to="/forms">
				<ClipboardCheck />
				Forms
			</Link>
		),
	},
	{
		url: "/audit-events",
		title: "Audit events",
		key: "audit-events",
		link: (
			<Link to="/audit-events">
				<ShieldUser />
				Audit events
			</Link>
		),
	},
	{
		url: "/async-operations",
		title: "Async operations",
		link: (
			<Link to="/async-operations">
				<ListChecks />
				Async operations
			</Link>
		),
	},
];

const isActiveNavItem = (item: { url: string }, currentPath: string) => {
	return (
		currentPath === item.url ||
		(currentPath.startsWith(item.url) && item.url !== "/") ||
		currentPath === `${UI_BASE_PATH}/${item.url}`
	);
};

export function AidboxSidebar({
	sidebarMode,
	setSidebarMode,
}: {
	sidebarMode: SidebarMode;
	setSidebarMode: (mode: SidebarMode) => void;
}) {
	const routerState = useRouterState();
	const currentPath = routerState.location.pathname;
	const sidebar = useSidebar();
	const { data: auditLogEnabled } = useAuditLogEnabled();
	const { data: boxInfo } = useBoxInfo();
	const { badge: policyBadge } = useAccessPolicyReview({ active: false });

	const visibleMenuItems = mainMenuItems.filter(
		(item) => item.key !== "audit-events" || auditLogEnabled,
	);

	useEffect(() => {
		sidebar.setOpen(sidebarMode === "expanded");
	}, [sidebarMode, sidebar]);

	return (
		<Sidebar
			collapsible="icon"
			data-sidebar-mode={sidebarMode}
			className="relative h-full"
		>
			<SidebarContent>
				<SidebarGroup>
					<SidebarGroupContent>
						<SidebarMenu>
							{visibleMenuItems.map((item) => (
								<SidebarMenuItem key={item.title}>
									<SidebarMenuButton
										asChild
										isActive={isActiveNavItem(item, currentPath)}
										tooltip={{ sideOffset: 16, children: item.title }}
										className="text-nowrap"
									>
										{item.link}
									</SidebarMenuButton>
									{item.url === "/database" && policyBadge && (
										<SidebarMenuBadge className="top-1.5 group-data-[collapsible=icon]:flex group-data-[collapsible=icon]:top-0 group-data-[collapsible=icon]:right-0">
											<span className="group-data-[collapsible=icon]:hidden">
												<ReviewBadgeTag badge={policyBadge} />
											</span>
											<ReviewBadgeDot badge={policyBadge} />
										</SidebarMenuBadge>
									)}
								</SidebarMenuItem>
							))}
						</SidebarMenu>
					</SidebarGroupContent>
				</SidebarGroup>
			</SidebarContent>
			<SidebarFooter>
				<SidebarGroup>
					<SidebarGroupContent>
						<SidebarMenu>
							<SidebarMenuItem>
								<SidebarMenuButton
									asChild
									isActive={isActiveNavItem({ url: "/settings" }, currentPath)}
									tooltip={{ sideOffset: 16, children: "Settings" }}
									className="text-nowrap"
								>
									<Link to="/settings">
										<Settings />
										Settings
									</Link>
								</SidebarMenuButton>
							</SidebarMenuItem>
							<SidebarMenuItem>
								<SidebarMenuButton
									onClick={() =>
										sidebarMode === "expanded"
											? setSidebarMode("collapsed")
											: setSidebarMode("expanded")
									}
								>
									{sidebarMode === "expanded" ? (
										<PanelLeftClose />
									) : (
										<PanelLeftOpen />
									)}
									{boxInfo?.about?.version ?? ""}
								</SidebarMenuButton>
							</SidebarMenuItem>
						</SidebarMenu>
					</SidebarGroupContent>
				</SidebarGroup>
			</SidebarFooter>
		</Sidebar>
	);
}
