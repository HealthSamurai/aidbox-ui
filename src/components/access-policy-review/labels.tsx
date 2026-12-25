import { Tag } from "@health-samurai/react-components";
import { Link } from "@tanstack/react-router";
import { CircleAlert } from "lucide-react";
import type { CallerAccess } from "./rules/by-caller";
import type { Surface } from "./rules/probes";
import type { openStatus, ReviewBadge } from "./rules/summary";
import type { Audience, PolicyReview, Severity } from "./rules/types";

export const SEVERITY_LABEL: Record<Severity, string> = {
	critical: "Critical",
	high: "High",
	medium: "Medium",
	info: "Info",
};

const SEVERITY_COLOR = {
	critical: "red",
	high: "red",
	medium: "yellow",
	info: "gray",
} as const;

export function SeverityTag({ severity }: { severity: Severity }) {
	return (
		<Tag
			size="small"
			color={SEVERITY_COLOR[severity]}
			vibrance={severity === "critical" ? "vivid" : "subtle"}
		>
			{SEVERITY_LABEL[severity]}
		</Tag>
	);
}

/** Exclamation mark with the number of open findings; nothing when there are none. */
export function ReviewBadgeTag({ badge }: { badge: ReviewBadge | undefined }) {
	if (!badge) return null;
	const danger = badge.tone === "danger";
	return (
		<Tag
			size="small"
			shape="round"
			vibrance="vivid"
			color={danger ? "red" : "yellow"}
			className={danger ? undefined : "text-text-primary"}
			icon={<CircleAlert />}
			showIcon
			title={
				danger
					? `${badge.count} critical or high access policy findings`
					: `${badge.count} access policy findings to review`
			}
		>
			{badge.count}
		</Tag>
	);
}

/** Small mark for the collapsed sidebar, where the number does not fit. */
export function ReviewBadgeDot({ badge }: { badge: ReviewBadge }) {
	const color =
		badge.tone === "danger" ? "bg-utility-red" : "bg-utility-yellow";
	return (
		<span
			className={`hidden size-2 rounded-full group-data-[collapsible=icon]:block ${color}`}
		/>
	);
}

export function audienceLabel(audience: Audience): string {
	if (audience.kind === "everyone") return "Everyone, including anonymous";
	if (audience.kind === "operation") return `Everyone on ${audience.id}`;
	if (audience.kind === "role") return `Role ${audience.name}`;
	if (audience.kind === "caller") {
		const on = audience.on ? ` on ${audience.on.join(", ")}` : "";
		return audience.text + on;
	}
	return `${audience.kind === "client" ? "Client" : "User"}/${audience.id}`;
}

const SURFACE_LABEL: Record<Surface, [string, "red" | "yellow" | "gray"]> = {
	admin: ["Administrative endpoints", "red"],
	"security-write": ["Security resources: write", "red"],
	"data-write": ["Data: write", "yellow"],
	"security-read": ["Security resources: read", "yellow"],
	"data-read": ["Data: read", "gray"],
};

/** What a caller reaches through all of its policies, as tags. */
export function CallerAccessTags({ access }: { access: CallerAccess }) {
	if (access.fullAccess) {
		return (
			<Tag size="small" color="blue" vibrance="subtle">
				Full access
			</Tag>
		);
	}
	if (access.surfaces.length === 0) {
		return (
			<span className="text-text-tertiary">
				{access.unchecked ? "Not checked" : "Nothing reached"}
			</span>
		);
	}
	return (
		<div className="flex flex-wrap gap-1">
			{access.surfaces.map((surface) => {
				const [label, color] = SURFACE_LABEL[surface];
				return (
					<Tag key={surface} size="small" color={color} vibrance="subtle">
						{label}
					</Tag>
				);
			})}
		</div>
	);
}

export function AudienceList({ audience }: { audience: Audience[] }) {
	return <span>{audience.map(audienceLabel).join(", ")}</span>;
}

export function PolicyLink({ id }: { id: string }) {
	return (
		<Link
			to="/resource/$resourceType/edit/$id"
			params={{ resourceType: "AccessPolicy", id }}
			search={{ tab: "builder", mode: "yaml", builderTab: "form" }}
			onClick={(event) => event.stopPropagation()}
			className="text-text-link hover:underline"
		>
			{id}
		</Link>
	);
}

type StatusColor = "red" | "yellow" | "green" | "gray" | "blue";

/** A policy with the status its open findings give it. */
export interface PolicyState {
	review: PolicyReview;
	status: ReturnType<typeof openStatus>;
}

function policyStatus({ review, status }: PolicyState): [string, StatusColor] {
	if (review.system) return ["System", "gray"];
	if (review.inactive) return ["Inactive", "gray"];
	if (review.fullAccess) return ["Full access", "blue"];
	if (status === "danger") return ["Danger", "red"];
	if (status === "review") return ["Review", "yellow"];
	if (status === "intended") return ["Intended", "gray"];
	return ["OK", "green"];
}

/** Order of the policy list: what needs attention first, system policies last. */
export function policyRank(state: PolicyState): number {
	const labels = [
		"Danger",
		"Review",
		"Inactive",
		"Intended",
		"OK",
		"Full access",
		"System",
	];
	return labels.indexOf(policyStatus(state)[0]);
}

export function PolicyStatusTag(state: PolicyState) {
	const [label, color] = policyStatus(state);
	return (
		<Tag size="small" color={color} vibrance="subtle">
			{label}
		</Tag>
	);
}
