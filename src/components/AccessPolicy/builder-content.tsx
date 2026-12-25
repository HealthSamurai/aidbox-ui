import { defaultToastPlacement } from "@aidbox-ui/components/config";
import type { Resource } from "@aidbox-ui/fhir-types/hl7-fhir-r5-core";
import * as HSComp from "@health-samurai/react-components";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Router from "@tanstack/react-router";
import * as YAML from "js-yaml";
import * as Lucide from "lucide-react";
import React from "react";
import { useAidboxClient } from "../../AidboxClient";
import * as Utils from "../../api/utils";
import { invalidateAccessPolicyReview } from "../access-policy-review/api";
import { createResource, updateResource } from "../ResourceEditor/api";
import { EditorTab } from "../ResourceEditor/editor-tab";
import type { EditorMode } from "../ResourceEditor/types";
import { defaultTabFor, pageId } from "../ResourceEditor/types";
import { DevToolRequestPanel } from "./dev-tool-request-panel";
import { AccessPolicyContext } from "./page";

// `id` is intentionally NOT stripped: it must stay visible and editable in the
// text so the user can set it on create (and see it on edit). `resourceType` is
// fixed for AccessPolicy and `meta` is server-managed, so both stay hidden.
const STRIPPED_KEYS = ["resourceType", "meta"] as const;

function stripResource(resource: Resource): Record<string, unknown> {
	const result: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(resource)) {
		if (!(STRIPPED_KEYS as readonly string[]).includes(key)) {
			result[key] = value;
		}
	}
	return result;
}

function serializeResource(
	resource: Record<string, unknown>,
	mode: EditorMode,
	indent: number,
): string {
	if (mode === "yaml") {
		return YAML.dump(resource, { indent });
	}
	return JSON.stringify(resource, null, indent);
}

export const AccessPolicyBuilderContent = () => {
	const { accessPolicyId, accessPolicy, setAccessPolicy, setIsDirty } =
		React.useContext(AccessPolicyContext);
	const client = useAidboxClient();
	const queryClient = useQueryClient();
	const navigate = Router.useNavigate();
	const indent = 2;
	const [mode, setMode] = React.useState<EditorMode>("yaml");

	const saveMutation = useMutation({
		mutationFn: async () => {
			if (!accessPolicy) return;
			if (accessPolicyId) {
				return await updateResource(
					client,
					accessPolicy.resourceType,
					accessPolicyId,
					accessPolicy,
				);
			}
			return await createResource(
				client,
				accessPolicy.resourceType,
				accessPolicy,
			);
		},
		onError: Utils.onMutationError,
		onSuccess: (saved) => {
			HSComp.toast.success("Saved", defaultToastPlacement);
			setIsDirty(false);
			invalidateAccessPolicyReview(queryClient);
			if (accessPolicyId) {
				queryClient.invalidateQueries({
					queryKey: [pageId, accessPolicy?.resourceType, accessPolicyId],
				});
				return;
			}
			if (saved?.id) {
				const resourceType = accessPolicy?.resourceType ?? "AccessPolicy";
				navigate({
					to: "/resource/$resourceType/edit/$id",
					params: { resourceType, id: saved.id },
					search: {
						tab: defaultTabFor(resourceType),
						mode: "json" as const,
						builderTab: "form" as const,
					},
				});
			}
		},
	});

	const strippedRef = React.useRef(
		accessPolicy ? stripResource(accessPolicy) : {},
	);
	const initialStrippedTextRef = React.useRef(
		serializeResource(strippedRef.current, mode, indent),
	);
	const [strippedText, setStrippedText] = React.useState(
		initialStrippedTextRef.current,
	);

	const handleTextChange = (text: string) => {
		setStrippedText(text);
		setIsDirty(text !== initialStrippedTextRef.current);
		try {
			const parsed = mode === "yaml" ? YAML.load(text) : JSON.parse(text);
			strippedRef.current = parsed;
			if (accessPolicy) {
				const full = {
					// `id` comes from the parsed text (it is no longer stripped), so a
					// typed id is honored on create and preserved on edit.
					...parsed,
					resourceType: accessPolicy.resourceType,
					meta: (accessPolicy as unknown as Record<string, unknown>).meta,
				};
				setAccessPolicy(full);
			}
		} catch {
			// keep text as-is if parsing fails
		}
	};

	const handleSetMode = (newMode: EditorMode) => {
		try {
			const parsed =
				mode === "yaml" ? YAML.load(strippedText) : JSON.parse(strippedText);
			const newText = serializeResource(parsed, newMode, indent);
			setStrippedText(newText);
			initialStrippedTextRef.current = newText;
			strippedRef.current = parsed;
		} catch {
			// keep current if parsing fails
		}
		setMode(newMode);
	};

	const triggerFormat = () => {
		setStrippedText(serializeResource(strippedRef.current, mode, indent));
	};

	const actions = (
		<HSComp.Button
			variant="ghost"
			size="small"
			className="px-0! text-text-link"
			onClick={(event) => {
				event.preventDefault();
				saveMutation.mutate();
			}}
		>
			<Lucide.SaveIcon className="w-4 h-4" />
			Save
		</HSComp.Button>
	);

	return (
		<HSComp.ResizablePanelGroup
			direction="horizontal"
			autoSaveId="access-policy-builder"
		>
			<HSComp.ResizablePanel minSize={20}>
				<EditorTab
					mode={mode}
					setMode={handleSetMode}
					triggerFormat={triggerFormat}
					resourceText={strippedText}
					defaultResourceText={strippedText}
					setResourceText={handleTextChange}
					actions={actions}
				/>
			</HSComp.ResizablePanel>
			<HSComp.ResizableHandle />
			<HSComp.ResizablePanel minSize={30}>
				<DevToolRequestPanel />
			</HSComp.ResizablePanel>
		</HSComp.ResizablePanelGroup>
	);
};
