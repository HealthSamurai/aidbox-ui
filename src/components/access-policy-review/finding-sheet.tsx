import {
	Button,
	CodeEditor,
	Input,
	Sheet,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
	Tag,
} from "@health-samurai/react-components";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { AudienceList, PolicyLink, SeverityTag } from "./labels";
import { findingText } from "./rules/catalog";
import { PROBES } from "./rules/probes";
import { findingKey } from "./rules/summary";
import type {
	AccessPolicy,
	Finding,
	PolicyPath,
	ReviewContext,
} from "./rules/types";
import type { ReviewedFinding } from "./use-review";

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="flex flex-col gap-1.5">
			<h3 className="typo-label text-text-secondary">{title}</h3>
			<div className="typo-body text-text-primary">{children}</div>
		</section>
	);
}

/** The part of the policy the finding points to; the whole policy for an empty path. */
function policyFragment(policy: AccessPolicy, path: PolicyPath): string {
	const { meta: _meta, ...content } = policy;
	let value: unknown = content;
	for (const key of path) {
		value = (value as Record<string | number, unknown>)[key];
	}
	return JSON.stringify(value, null, 2);
}

function identityLabel(identity: string): string {
	if (identity === "anon") return "anonymous";
	if (identity === "user") return "any user";
	if (identity === "client") return "any client";
	const [kind, id] = identity.split(/:(.*)/);
	return `${kind === "client-id" ? "Client" : "User"}/${id}`;
}

function PassedProbes({ probe }: { probe: NonNullable<Finding["probe"]> }) {
	return (
		<ul className="flex flex-col gap-1">
			{probe.passed.map(({ identity, probeId }) => {
				const request = PROBES.find((p) => p.id === probeId)?.request;
				return (
					<li key={`${identity}-${probeId}`} className="flex gap-2">
						<code className="typo-code">
							{request?.["request-method"].toUpperCase()} {request?.uri}
						</code>
						<span className="text-text-secondary">
							as {identityLabel(identity)}
						</span>
					</li>
				);
			})}
		</ul>
	);
}

function Acknowledgement({
	item,
	onChange,
}: {
	item: ReviewedFinding;
	onChange: (reason: string | undefined) => void;
}) {
	const [reason, setReason] = useState("");
	if (item.acknowledged !== undefined) {
		return (
			<div className="flex items-center gap-2">
				<span>Marked as intended: {item.acknowledged}</span>
				<Button variant="link" size="small" onClick={() => onChange(undefined)}>
					Undo
				</Button>
			</div>
		);
	}
	return (
		<div className="flex flex-col gap-1.5">
			<div className="flex gap-2">
				<Input
					placeholder="Why is this intended?"
					value={reason}
					onChange={(event) => setReason(event.target.value)}
				/>
				<Button
					variant="secondary"
					disabled={reason.trim() === ""}
					onClick={() => onChange(reason.trim())}
				>
					Reviewed, intended
				</Button>
			</div>
			<span className="typo-body-xs text-text-tertiary">
				The mark hides the finding in this browser only and is reset when the
				policy changes. Other administrators still see the finding.
			</span>
		</div>
	);
}

export function FindingSheet({
	item,
	settings,
	onClose,
	onRecheck,
	onAcknowledge,
}: {
	item: ReviewedFinding | undefined;
	settings: ReviewContext["settings"];
	onClose: () => void;
	onRecheck: () => void;
	onAcknowledge: (item: ReviewedFinding, reason: string | undefined) => void;
}) {
	return (
		<Sheet
			open={item !== undefined}
			onOpenChange={(open) => !open && onClose()}
		>
			<SheetContent side="right" className="w-[640px] sm:max-w-[640px]">
				{item && (
					<FindingDetails
						key={findingKey(item.finding)}
						item={item}
						settings={settings}
						onRecheck={onRecheck}
						onAcknowledge={(reason) => onAcknowledge(item, reason)}
					/>
				)}
			</SheetContent>
		</Sheet>
	);
}

function FindingDetails({
	item,
	settings,
	onRecheck,
	onAcknowledge,
}: {
	item: ReviewedFinding;
	settings: ReviewContext["settings"];
	onRecheck: () => void;
	onAcknowledge: (reason: string | undefined) => void;
}) {
	const { finding, review } = item;
	const text = findingText(finding, settings);
	const fragment = policyFragment(review.policy, finding.path);
	return (
		<>
			<SheetHeader>
				<SheetTitle>{text.title}</SheetTitle>
				<SheetDescription>{text.summary}</SheetDescription>
			</SheetHeader>
			<div className="flex flex-col gap-5 px-4 overflow-auto flex-1">
				<div className="flex flex-wrap items-center gap-2 typo-body">
					<SeverityTag severity={finding.severity} />
					<PolicyLink id={finding.policyId} />
					<span className="text-text-secondary">
						applies to <AudienceList audience={finding.audience} />
					</span>
				</div>
				<Section title="Why it matters">{text.why}</Section>
				<Section
					title={
						finding.path.length > 0
							? `Policy fragment: ${finding.path.join(".")}`
							: "Policy"
					}
				>
					<div className="border border-border-secondary rounded max-h-64 overflow-auto">
						<CodeEditor
							readOnly
							currentValue={fragment}
							mode="json"
							lineNumbers={false}
							foldGutter={false}
						/>
					</div>
				</Section>
				{finding.probe && finding.probe.passed.length > 0 && (
					<Section title="Simulated requests that pass">
						<PassedProbes probe={finding.probe} />
						{finding.probe.confirmed && (
							<Tag size="small" color="red" vibrance="subtle" className="mt-2">
								Confirmed by simulated requests
							</Tag>
						)}
					</Section>
				)}
				<Section title="How to fix">
					<p>{text.fix}</p>
					<p className="flex gap-3 mt-1">
						{text.docs.map((doc) => (
							<a
								key={doc.url}
								href={doc.url}
								target="_blank"
								rel="noreferrer"
								className="text-text-link hover:underline"
							>
								{doc.label}
							</a>
						))}
					</p>
				</Section>
				{review.unchecked.length > 0 && (
					<Section title="Not checked">
						{review.unchecked.map((reason) => (
							<p key={reason}>{reason}</p>
						))}
					</Section>
				)}
				<Section title="Intended?">
					<Acknowledgement item={item} onChange={onAcknowledge} />
				</Section>
			</div>
			<SheetFooter className="flex-row">
				<Button asChild>
					<Link
						to="/resource/$resourceType/edit/$id"
						params={{ resourceType: "AccessPolicy", id: finding.policyId }}
						search={{ tab: "builder", mode: "yaml", builderTab: "form" }}
					>
						Open in editor
					</Link>
				</Button>
				<Button variant="secondary" onClick={onRecheck}>
					Re-check
				</Button>
			</SheetFooter>
		</>
	);
}
