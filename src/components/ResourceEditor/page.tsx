import {
	ClassicUiTab,
	classicUiLink,
	isLiquidTemplateLibrary,
} from "@aidbox-ui/components/Forms/classic-ui-tab";
import type {
	Questionnaire,
	QuestionnaireResponse,
} from "@aidbox-ui/fhir-types/hl7-fhir-r4-core/index";
import type {
	OperationOutcome,
	OperationOutcomeIssue,
	Resource,
} from "@aidbox-ui/fhir-types/hl7-fhir-r5-core";
import { isOperationOutcome } from "@aidbox-ui/fhir-types/hl7-fhir-r5-core";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { CodeEditorView } from "@health-samurai/react-components";
import * as HSComp from "@health-samurai/react-components";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type * as Router from "@tanstack/react-router";
import * as YAML from "js-yaml";
import React from "react";
import { useAidboxClient } from "../../AidboxClient";
import * as ApiUtils from "../../api/utils";
import { useUnsavedChangesBlocker } from "../../hooks/useUnsavedChangesBlocker";
import { storeSelectedTab } from "../../routes/resource.$resourceType.create";
import {
	findJsonPathOffset,
	findYamlPathOffset,
	outcomeToIssueLines,
} from "../../utils/json-path-offset";
import { useWebMCPResourceEditor } from "../../webmcp/resource-editor";
import type { ResourceEditorActions } from "../../webmcp/resource-editor-context";
import { AccessPolicyBuilderContent } from "../AccessPolicy/builder-content";
import { AccessPolicyProvider } from "../AccessPolicy/page";
import { invalidateAccessPolicyReview } from "../access-policy-review/api";
import { CodeSystemBuilderContent } from "../CodeSystem/builder-content";
import { CodeSystemProvider } from "../CodeSystem/page";
import { ConceptMapBuilderContent } from "../ConceptMap/builder-content";
import { ConceptMapProvider } from "../ConceptMap/page";
import { EmptyState } from "../empty-state";
import { MaterializationBuilderContent } from "../Materialization/builder-content";
import { MaterializationsTab } from "../Materialization/target-tab";
import { SearchParameterBuilderContent } from "../SearchParameter/builder-content";
import { IndexesTab as SearchParameterIndexesTab } from "../SearchParameter/indexes-tab";
import { StatsTab as SearchParameterStatsTab } from "../SearchParameter/stats-tab";
import { SQLQueryBuilderContent } from "../SQLQueryBuilder/builder-content";
import { LineageTab } from "../SQLQueryBuilder/lineage/lineage-tab";
import { SQLQueryProvider } from "../SQLQueryBuilder/page";
import { SQL_QUERY_PROFILE, SQL_VIEW_PROFILE } from "../SQLQueryBuilder/types";
import { ValueSetBuilderContent } from "../ValueSet/builder-content";
import { ValueSetGraphTab } from "../ValueSet/graph/graph-tab";
import { ValueSetProvider } from "../ValueSet/page";
import { BuilderContent } from "../ViewDefinition/editor-panel-content";
import { ViewDefinitionLineageTab } from "../ViewDefinition/lineage/lineage-tab";
import { ViewDefinitionProvider } from "../ViewDefinition/page";
import {
	DeleteButton,
	MaterializeButton,
	SaveButton,
	type SaveHandle,
} from "./action";
import { deleteResource, fetchResource } from "./api";
import { EditTabContent } from "./edit-tab-content";
import { type EditorMode, pageId, type ResourceEditorTab } from "./types";

// The diff view of the History tab brings highlight.js with all its languages.
const loadVersionsTab = () => import("./versions-tab");
const VersionsTab = React.lazy(() =>
	loadVersionsTab().then((module) => ({ default: module.VersionsTab })),
);

// Same as the Loading state of VersionsTab, so the tab shows it from the start.
const VersionsTabLoading = () => (
	<div className="flex items-center justify-center h-full text-text-secondary">
		Loading...
	</div>
);

// The SDC builders and previews load with their tab, so the editor of every
// other resource type does not carry them.
const QuestionnairePreview = React.lazy(() =>
	import("@aidbox-ui/components/Forms/questionnaire-preview").then(
		(module) => ({
			default: module.QuestionnairePreview,
		}),
	),
);
const QuestionnaireResponsePreview = React.lazy(() =>
	import(
		"@aidbox-ui/components/Forms/questionnaire-preview/response-preview"
	).then((module) => ({ default: module.QuestionnaireResponsePreview })),
);
const SDCConfigBuilderContent = React.lazy(() =>
	import("@aidbox-ui/components/SDCConfig/builder-content").then((module) => ({
		default: module.SDCConfigBuilderContent,
	})),
);
const VoiceAgentBuilderContent = React.lazy(() =>
	import("@aidbox-ui/components/SDCVoiceAgent/agent-editor-page").then(
		(module) => ({ default: module.VoiceAgentBuilderContent }),
	),
);

type EditorTabItem = {
	value: string;
	trigger: React.ReactNode;
	content: React.ReactNode;
};

/** Empty unless this is an AidboxMaterialization, so the caller needs no branch. */
const materializationBuilderTab = (
	enabled: boolean,
	props: React.ComponentProps<typeof MaterializationBuilderContent>,
): EditorTabItem[] =>
	enabled
		? [
				{
					value: "builder",
					trigger: (
						<HSComp.TabsTrigger value="builder">Builder</HSComp.TabsTrigger>
					),
					content: (
						<HSComp.TabsContent
							value="builder"
							className="grow min-h-0 flex flex-col"
						>
							<MaterializationBuilderContent {...props} />
						</HSComp.TabsContent>
					),
				},
			]
		: [];

/**
 * The row of editor tabs, plus a tab-looking link into the classic SDC UI for
 * the resources edited there. Hidden when there is nothing to switch to.
 */
const EditorTabBar = ({
	tabs,
	resourceType,
	id,
	isLiquidTemplate,
}: {
	tabs: EditorTabItem[];
	resourceType: string;
	id: string | undefined;
	isLiquidTemplate: boolean;
}) => {
	const classicUi = classicUiLink(resourceType, id, isLiquidTemplate);
	if (tabs.length < 2 && !classicUi) return null;
	return (
		<div className="flex items-center bg-bg-primary px-4 border-b h-10 flex-none">
			<HSComp.TabsList>{tabs.map((t) => t.trigger)}</HSComp.TabsList>
			{classicUi && <ClassicUiTab {...classicUi} />}
		</div>
	);
};

/** Empty unless this is an SDCConfig, so the caller needs no branch. */
const sdcConfigBuilderTab = (
	enabled: boolean,
	props: React.ComponentProps<typeof SDCConfigBuilderContent>,
): EditorTabItem[] =>
	enabled
		? [
				{
					value: "builder",
					trigger: (
						<HSComp.TabsTrigger value="builder">Builder</HSComp.TabsTrigger>
					),
					content: (
						<HSComp.TabsContent
							value="builder"
							className="grow min-h-0 flex flex-col"
						>
							<React.Suspense fallback={null}>
								<SDCConfigBuilderContent {...props} />
							</React.Suspense>
						</HSComp.TabsContent>
					),
				},
			]
		: [];

/** The form a Questionnaire or a QuestionnaireResponse renders to. */
const formPreview = (resourceType: string, resource: Resource) => {
	if (resourceType === "Questionnaire")
		return (
			<QuestionnairePreview
				questionnaire={resource as Questionnaire}
				rendererSwitch
			/>
		);
	if (resourceType === "QuestionnaireResponse")
		return (
			<QuestionnaireResponsePreview
				questionnaireResponse={resource as QuestionnaireResponse}
			/>
		);
	return undefined;
};

/** Empty without a preview, so the caller needs no branch. */
const formPreviewTab = (preview: React.ReactNode): EditorTabItem[] =>
	preview
		? [
				{
					value: "preview",
					trigger: (
						<HSComp.TabsTrigger value="preview">Preview</HSComp.TabsTrigger>
					),
					content: (
						<HSComp.TabsContent value="preview" className="grow min-h-0">
							<React.Suspense fallback={null}>{preview}</React.Suspense>
						</HSComp.TabsContent>
					),
				},
			]
		: [];

/** The voice agent saves itself; the editor refetches the resource afterwards. */
const VoiceAgentBuilderTab = ({
	id,
	onDeleted,
}: {
	id: string | undefined;
	onDeleted: (() => void) | undefined;
}) => {
	const queryClient = useQueryClient();
	return (
		<React.Suspense fallback={null}>
			<VoiceAgentBuilderContent
				agentId={id}
				onDeleted={onDeleted}
				onSaved={() =>
					void queryClient.invalidateQueries({
						queryKey: [pageId, "SDCVoiceAgent", id],
					})
				}
			/>
		</React.Suspense>
	);
};

/** Empty unless this is an SDCVoiceAgent, so the caller needs no branch. */
const voiceAgentBuilderTab = (
	enabled: boolean,
	props: React.ComponentProps<typeof VoiceAgentBuilderTab>,
): EditorTabItem[] =>
	enabled
		? [
				{
					value: "builder",
					trigger: (
						<HSComp.TabsTrigger value="builder">Builder</HSComp.TabsTrigger>
					),
					content: (
						<HSComp.TabsContent value="builder" className="grow min-h-0">
							<VoiceAgentBuilderTab {...props} />
						</HSComp.TabsContent>
					),
				},
			]
		: [];

/**
 * Empty unless the resource can be materialized, so the caller needs no branch.
 * A Library only qualifies as a SQLView — a SQLQuery typically takes
 * parameters, and a stored view is one fixed query.
 */
const materializationsTab = (
	id: string | undefined,
	isSqlView: boolean,
	props: React.ComponentProps<typeof MaterializationsTab>,
): EditorTabItem[] =>
	id && (props.resourceType === "ViewDefinition" || isSqlView)
		? [
				{
					value: "materializations",
					trigger: (
						<HSComp.TabsTrigger value="materializations">
							Materializations
						</HSComp.TabsTrigger>
					),
					content: (
						<HSComp.TabsContent
							value="materializations"
							className="grow min-h-0 flex flex-col"
						>
							<MaterializationsTab {...props} />
						</HSComp.TabsContent>
					),
				},
			]
		: [];

interface ResourceEditorPageProps {
	id?: string;
	resourceType: string;
	tab: ResourceEditorTab;
	mode: EditorMode;
	indent?: number;
	navigate: <T extends string>(
		opts: Router.NavigateOptions<Router.RegisteredRouter, T, T>,
	) => Promise<void>;
	onCreated?: (id: string) => void;
	onDeleted?: () => void;
}

export const ResourceEditorPageWithLoader = (
	props: ResourceEditorPageProps,
) => {
	const client = useAidboxClient();

	const { resourceType, id } = props;

	const {
		data: resourceData,
		isLoading,
		error,
		dataUpdatedAt,
	} = useQuery({
		enabled: id !== undefined,
		queryKey: [pageId, resourceType, id],
		queryFn: async () => {
			if (!id) throw new Error("Impossible");
			return await fetchResource(client, resourceType, id);
		},
		retry: false,
	});

	if (isLoading) {
		return (
			<div className="flex items-center justify-center h-full text-text-secondary">
				<div className="text-center">
					<div className="text-lg mb-2">Loading Resource...</div>
					<div className="text-sm">ID: {id}</div>
				</div>
			</div>
		);
	}

	if (error) {
		return (
			<div className="flex items-center justify-center h-full text-red-500">
				<div className="text-center">
					<div className="text-lg mb-2">Failed to load resource</div>
					<div className="text-sm">{error.message}</div>
				</div>
			</div>
		);
	}

	if (!resourceData)
		return (
			<EmptyState
				title="Failed to load resource"
				description="Resource not found"
			/>
		);

	return (
		<ResourceEditorPage
			// Remount on id/type change so `useState(initialResource)` re-initializes —
			// otherwise navigating to a sibling resource keeps the previous one's
			// state. dataUpdatedAt guards against in-place updates of the same id
			// (e.g. Save invalidates the query and refetches): Aidbox doesn't expose
			// meta.versionId, so we key off the query's last successful fetch time.
			key={`${resourceType}/${id ?? ""}@${dataUpdatedAt}`}
			initialResource={resourceData}
			{...props}
		/>
	);
};

function libraryHasProfile(resource: Resource, profile: string): boolean {
	return Boolean(
		(resource as { meta?: { profile?: string[] } }).meta?.profile?.includes(
			profile,
		),
	);
}

function detectSqlLibrary(resource: Resource, isLibrary: boolean) {
	const isSQLView = isLibrary && libraryHasProfile(resource, SQL_VIEW_PROFILE);
	const isSQLQuery =
		isLibrary && libraryHasProfile(resource, SQL_QUERY_PROFILE);
	return {
		isSQLView,
		isSQLQuery,
		isSqlLibrary: isSQLView || isSQLQuery,
		builderLabel: isSQLView ? "SQLView" : "SQLQuery",
	};
}

export const ResourceEditorPage = ({
	id,
	resourceType,
	tab,
	mode,
	indent = 2,
	navigate,
	onCreated,
	onDeleted,
	initialResource,
}: ResourceEditorPageProps & { initialResource: Resource }) => {
	const client = useAidboxClient();
	const queryClient = useQueryClient();

	const [resource, setResource] = React.useState<Resource>(initialResource);
	const initialTextRef = React.useRef(
		mode === "yaml"
			? YAML.dump(initialResource, { indent })
			: JSON.stringify(initialResource, undefined, indent),
	);
	const [resourceText, setResourceText] = React.useState<string>(
		initialTextRef.current,
	);

	const triggerFormat = () => {
		let text: string;
		if (mode === "yaml") {
			text = YAML.dump(resource, { indent });
		} else {
			text = JSON.stringify(resource, null, indent);
		}
		setResourceText(text);
	};

	const setMode = (newMode: EditorMode) => {
		const newText =
			newMode === "yaml"
				? YAML.dump(resource, { indent })
				: JSON.stringify(resource, null, indent);
		setResourceText(newText);
		initialTextRef.current = newText;
		navigate({
			search: (prev: Record<string, unknown>) => ({
				...prev,
				mode: newMode,
			}),
		});
	};

	const {
		isDirty: editDirty,
		setIsDirty: setEditDirty,
		proceed: editProceed,
		reset: editReset,
		status: editBlockerStatus,
	} = useUnsavedChangesBlocker();
	const editDismissedRef = React.useRef(false);

	const handleTextChange = (text: string) => {
		setResourceText(text);
		setSaveError(null);
		setEditDirty(text !== initialTextRef.current);
		try {
			const parsed = mode === "yaml" ? YAML.load(text) : JSON.parse(text);
			setResource(parsed);
		} catch {
			// keeps text as-is if parsing failed
		}
	};

	const handleResourceChange = (next: Resource) => {
		setResource(next);
		setSaveError(null);
		const text =
			mode === "yaml"
				? YAML.dump(next, { indent })
				: JSON.stringify(next, null, indent);
		setResourceText(text);
		setEditDirty(text !== initialTextRef.current);
	};

	const editorViewRef = React.useRef<CodeEditorView | null>(null);
	const saveRef = React.useRef<SaveHandle>(null);

	const [saveError, setSaveError] = React.useState<OperationOutcome | null>(
		null,
	);
	const [materializeError, setMaterializeError] = React.useState<Error | null>(
		null,
	);

	const handleSaveError = React.useCallback((error: Error) => {
		// Toast first — the inline OperationOutcome panel only shows on the
		// Edit tab, so on Builder/Stats/Indexes the user would otherwise see
		// no feedback at all when a save fails.
		if (isOperationOutcome(error.cause)) {
			const oo = error.cause;
			const issues = ApiUtils.parseOperationOutcome(oo);
			const first = issues[0];
			ApiUtils.toastError(
				first?.expression || "Failed to save",
				first?.diagnostics || error.message,
			);
			setSaveError(oo);
		} else {
			ApiUtils.toastError("Failed to save", error.message);
			setSaveError({
				resourceType: "OperationOutcome",
				issue: [
					{
						severity: "error",
						code: "exception",
						diagnostics: error.message,
					},
				],
			});
		}
	}, []);

	const handleIssueClick = React.useCallback(
		(issue: OperationOutcomeIssue) => {
			const view = editorViewRef.current;
			if (!view || !issue.expression?.length) return;
			const text = view.state.doc.toString();
			const expr = issue.expression[0] as string;
			const offset =
				mode === "yaml"
					? findYamlPathOffset(text, expr)
					: findJsonPathOffset(text, expr);
			if (offset == null) return;
			view.dispatch({
				selection: EditorSelection.cursor(offset),
				effects: EditorView.scrollIntoView(offset, { y: "center" }),
			});
			view.focus();
		},
		[mode],
	);

	const issueLineNumbers = React.useMemo(() => {
		if (!saveError?.issue) return undefined;
		const lines = outcomeToIssueLines(resourceText, saveError.issue, mode);
		return lines.length > 0 ? lines : undefined;
	}, [saveError, resourceText, mode]);

	const handleOnTabSelect = (value: ResourceEditorTab) => {
		if (editDismissedRef.current) {
			editDismissedRef.current = false;
			const text =
				mode === "yaml"
					? YAML.dump(initialResource, { indent })
					: JSON.stringify(initialResource, null, indent);
			setResourceText(text);
			initialTextRef.current = text;
			setResource(initialResource);
			setEditDirty(false);
			setSaveError(null);
		}
		storeSelectedTab(value);
		navigate({
			search: (prev: Record<string, unknown>) => ({ ...prev, tab: value }),
		});
	};

	const actionsRef = React.useRef<ResourceEditorActions>(null);

	actionsRef.current = {
		switchTab: async (value: ResourceEditorTab) => {
			storeSelectedTab(value);
			const url = new URL(window.location.href);
			url.searchParams.set("tab", value);
			window.history.pushState(window.history.state, "", url);
			window.dispatchEvent(new PopStateEvent("popstate"));
			if (value === "history") await loadVersionsTab();
		},
		getTab: () => tab,
		editorSwitchMode: setMode,
		editorGetMode: () => mode,
		editorGetValue: () => resourceText,
		editorSetValue: handleTextChange,
		editorFormat: triggerFormat,
		editorSave: async () => {
			try {
				const result = await saveRef.current?.save();
				return { status: "ok" as const, id: result?.id ?? id ?? "" };
			} catch (e) {
				// handleSaveError already called by SaveButton's onError
				const issues =
					e instanceof Error && isOperationOutcome(e.cause)
						? e.cause.issue
						: [
								{
									severity: "error" as const,
									code: "exception" as const,
									diagnostics: e instanceof Error ? e.message : String(e),
								},
							];
				return { status: "error" as const, issues };
			}
		},
		editorGetValidationErrors: () => saveError?.issue ?? null,
		editorDelete: async () => {
			if (!id)
				return {
					status: "error",
					message: "Cannot delete: resource has no ID",
				};
			try {
				await deleteResource(client, resourceType, id);
				if (resourceType === "AccessPolicy") {
					invalidateAccessPolicyReview(queryClient);
				}
				setEditDirty(false);
				window.dispatchEvent(new Event("aidbox-resource-deleted"));
				if (onDeleted) {
					onDeleted();
				} else {
					navigate({
						to: "/resource/$resourceType",
						params: { resourceType },
					});
				}
				return { status: "ok" };
			} catch (e) {
				return {
					status: "error",
					message: e instanceof Error ? e.message : String(e),
				};
			}
		},
		// Stubs — overridden by EditTabContent/ProfilePanel
		editorToggleProfilePanel: () => {},
		editorGetProfile: () => ({ open: false }),
		editorChooseProfile: () => {},
		// Stubs — overridden by VersionsTab
		historyListVersions: () => null,
		historySelectVersion: () => {},
		historyGetSelected: () => null,
		historyGetViewMode: () => "raw",
		historySwitchViewMode: () => {},
		historyGetRawMode: () => "json",
		historySwitchRawMode: () => {},
		historyRestore: async () => ({
			status: "error",
			message: "History tab is not active",
		}),
		historyGetSelectedDiff: () => null,
	};

	useWebMCPResourceEditor(actionsRef);

	const isViewDefinition = resourceType === "ViewDefinition";
	const isAccessPolicy = resourceType === "AccessPolicy";
	const isSearchParameter = resourceType === "SearchParameter";
	const isLibrary = resourceType === "Library";
	const isValueSet = resourceType === "ValueSet";
	const isCodeSystem = resourceType === "CodeSystem";
	const isConceptMap = resourceType === "ConceptMap";
	const isMaterialization = resourceType === "AidboxMaterialization";
	const isSDCConfig = resourceType === "SDCConfig";
	const isSDCVoiceAgent = resourceType === "SDCVoiceAgent";
	const { isSqlLibrary, isSQLView, builderLabel } = detectSqlLibrary(
		initialResource,
		isLibrary,
	);
	// Edited in the classic template editor, so the SQL builder has no business here.
	const isLiquidTemplate = isLiquidTemplateLibrary(initialResource);

	const tabs: {
		value: string;
		trigger: React.ReactNode;
		content: React.ReactNode;
	}[] = [];

	if (isViewDefinition) {
		tabs.push({
			value: "builder",
			trigger: (
				<HSComp.TabsTrigger value="builder">
					ViewDefinition Builder
				</HSComp.TabsTrigger>
			),
			content: (
				<HSComp.TabsContent value="builder" className="grow min-h-0">
					<BuilderContent />
				</HSComp.TabsContent>
			),
		});
	}

	if (isValueSet) {
		tabs.push({
			value: "builder",
			trigger: (
				<HSComp.TabsTrigger value="builder">
					ValueSet Builder
				</HSComp.TabsTrigger>
			),
			content: (
				<HSComp.TabsContent value="builder" className="grow min-h-0">
					<ValueSetBuilderContent />
				</HSComp.TabsContent>
			),
		});
		tabs.push({
			value: "graph",
			trigger: <HSComp.TabsTrigger value="graph">Graph</HSComp.TabsTrigger>,
			content: (
				<HSComp.TabsContent value="graph" className="grow min-h-0 flex">
					<ValueSetGraphTab />
				</HSComp.TabsContent>
			),
		});
	}

	if (isCodeSystem) {
		tabs.push({
			value: "builder",
			trigger: (
				<HSComp.TabsTrigger value="builder">
					CodeSystem Builder
				</HSComp.TabsTrigger>
			),
			content: (
				<HSComp.TabsContent value="builder" className="grow min-h-0">
					<CodeSystemBuilderContent />
				</HSComp.TabsContent>
			),
		});
	}

	if (isConceptMap) {
		tabs.push({
			value: "builder",
			trigger: (
				<HSComp.TabsTrigger value="builder">
					ConceptMap Builder
				</HSComp.TabsTrigger>
			),
			content: (
				<HSComp.TabsContent value="builder" className="grow min-h-0">
					<ConceptMapBuilderContent />
				</HSComp.TabsContent>
			),
		});
	}

	if (isViewDefinition && id) {
		tabs.push({
			value: "lineage",
			trigger: <HSComp.TabsTrigger value="lineage">Lineage</HSComp.TabsTrigger>,
			content: (
				<HSComp.TabsContent value="lineage" className="grow min-h-0 flex">
					<ViewDefinitionLineageTab />
				</HSComp.TabsContent>
			),
		});
	}

	if (isLibrary && !isLiquidTemplate) {
		tabs.push({
			value: "sqlquery",
			trigger: (
				<HSComp.TabsTrigger value="sqlquery">
					{builderLabel} Builder
				</HSComp.TabsTrigger>
			),
			content: (
				<HSComp.TabsContent value="sqlquery" className="grow min-h-0 flex">
					<SQLQueryBuilderContent />
				</HSComp.TabsContent>
			),
		});
	}

	if (isSqlLibrary) {
		tabs.push({
			value: "lineage",
			trigger: <HSComp.TabsTrigger value="lineage">Lineage</HSComp.TabsTrigger>,
			content: (
				<HSComp.TabsContent value="lineage" className="grow min-h-0 flex">
					<LineageTab />
				</HSComp.TabsContent>
			),
		});
	}

	const editActions = (
		<>
			<SaveButton
				resourceType={resourceType}
				id={id}
				resource={resourceText}
				mode={mode}
				client={client}
				onError={handleSaveError}
				onSuccess={() => setEditDirty(false)}
				onCreated={onCreated}
				saveRef={saveRef}
			/>
			{id && isMaterialization && (
				<MaterializeButton
					client={client}
					resourceType={resourceType}
					id={id}
					onError={setMaterializeError}
					onSuccess={() => setMaterializeError(null)}
				/>
			)}
			{id && (
				<DeleteButton
					client={client}
					resourceType={resourceType}
					id={id}
					onDeleted={onDeleted}
				/>
			)}
		</>
	);

	if (isAccessPolicy) {
		tabs.push({
			value: "builder",
			trigger: (
				<HSComp.TabsTrigger value="builder">Dev Tool</HSComp.TabsTrigger>
			),
			content: (
				<HSComp.TabsContent value="builder" className="grow min-h-0">
					<AccessPolicyBuilderContent />
				</HSComp.TabsContent>
			),
		});
	}

	tabs.push(...materializationsTab(id, isSQLView, { resource, resourceType }));

	tabs.push(
		...materializationBuilderTab(isMaterialization, {
			resource,
			onResourceChange: handleResourceChange,
			actions: editActions,
			saveError,
			materializeError,
			onDismissMaterializeError: () => setMaterializeError(null),
		}),
	);

	tabs.push(
		...sdcConfigBuilderTab(isSDCConfig, {
			resource,
			onResourceChange: handleResourceChange,
			actions: editActions,
			saveError,
		}),
	);
	tabs.push(...voiceAgentBuilderTab(isSDCVoiceAgent, { id, onDeleted }));

	if (isSearchParameter) {
		tabs.push({
			value: "builder",
			trigger: <HSComp.TabsTrigger value="builder">Builder</HSComp.TabsTrigger>,
			content: (
				<HSComp.TabsContent
					value="builder"
					className="grow min-h-0 flex flex-col"
				>
					<SearchParameterBuilderContent
						client={client}
						resource={resource}
						onResourceChange={handleResourceChange}
						actions={editActions}
						saveError={saveError}
						isDirty={editDirty}
					/>
				</HSComp.TabsContent>
			),
		});

		if (id) {
			const sp = resource as { code?: string; base?: string[] };
			tabs.push({
				value: "stats",
				trigger: <HSComp.TabsTrigger value="stats">Stats</HSComp.TabsTrigger>,
				content: (
					<HSComp.TabsContent
						value="stats"
						className="grow min-h-0 flex flex-col"
					>
						<SearchParameterStatsTab
							client={client}
							bases={sp.base ?? []}
							code={sp.code ?? ""}
						/>
					</HSComp.TabsContent>
				),
			});
			tabs.push({
				value: "indexes",
				trigger: (
					<HSComp.TabsTrigger value="indexes">Indexes</HSComp.TabsTrigger>
				),
				content: (
					<HSComp.TabsContent
						value="indexes"
						className="grow min-h-0 flex flex-col"
					>
						<SearchParameterIndexesTab
							client={client}
							bases={sp.base ?? []}
							code={sp.code ?? ""}
						/>
					</HSComp.TabsContent>
				),
			});
		}
	}

	tabs.push({
		value: "edit",
		trigger: <HSComp.TabsTrigger value="edit">Edit</HSComp.TabsTrigger>,
		content: (
			<HSComp.TabsContent value={"edit"}>
				<EditTabContent
					mode={mode}
					setMode={setMode}
					triggerFormat={triggerFormat}
					resourceText={resourceText}
					defaultResourceText={resourceText}
					setResourceText={handleTextChange}
					viewCallback={(view) => {
						editorViewRef.current = view;
					}}
					actions={editActions}
					saveError={saveError}
					onIssueClick={handleIssueClick}
					issueLineNumbers={issueLineNumbers}
					resourceType={resourceType}
					storageKey="resourceEditor-profileOpen"
					autoSaveId="resource-editor-horizontal-panel"
					actionsRef={actionsRef}
					resource={resource}
					onApplyProfile={(profileUrl) => {
						const meta = resource.meta ?? {};
						const profiles = meta.profile ?? [];
						if (
							!profiles.some(
								(p) => p.split("|")[0] === profileUrl.split("|")[0],
							)
						) {
							const updated = {
								...resource,
								meta: { ...meta, profile: [...profiles, profileUrl] },
							};
							const text =
								mode === "yaml"
									? YAML.dump(updated, { indent })
									: JSON.stringify(updated, null, indent);
							handleTextChange(text);
						}
					}}
				/>
			</HSComp.TabsContent>
		),
	});

	tabs.push(...formPreviewTab(formPreview(resourceType, resource)));

	const hasHistoryTab = !isLibrary && !isViewDefinition;
	if (id && hasHistoryTab) {
		tabs.push({
			value: "history",
			trigger: <HSComp.TabsTrigger value="history">History</HSComp.TabsTrigger>,
			content: (
				<HSComp.TabsContent value={"history"}>
					<React.Suspense fallback={<VersionsTabLoading />}>
						<VersionsTab
							id={id}
							resourceType={resourceType}
							actionsRef={actionsRef}
						/>
					</React.Suspense>
				</HSComp.TabsContent>
			),
		});
	}

	const availableTabs = tabs.map((t) => t.value);
	const effectiveTab = availableTabs.includes(tab)
		? tab
		: (availableTabs[0] as ResourceEditorTab | undefined);

	const content = (
		<>
			<HSComp.Tabs
				value={effectiveTab}
				onValueChange={handleOnTabSelect}
				className="grow min-h-0"
			>
				<EditorTabBar
					tabs={tabs}
					resourceType={resourceType}
					id={id}
					isLiquidTemplate={isLiquidTemplate}
				/>
				{tabs.map((t) => t.content)}
			</HSComp.Tabs>

			<HSComp.AlertDialog
				open={editBlockerStatus === "blocked"}
				onOpenChange={(open) => {
					if (!open) editReset?.();
				}}
			>
				<HSComp.AlertDialogContent>
					<HSComp.AlertDialogHeader>
						<HSComp.AlertDialogTitle>Unsaved changes</HSComp.AlertDialogTitle>
					</HSComp.AlertDialogHeader>
					<HSComp.AlertDialogDescription>
						You have unsaved changes. Are you sure you want to leave this page?
						Your changes will be lost.
					</HSComp.AlertDialogDescription>
					<HSComp.AlertDialogFooter>
						<HSComp.AlertDialogCancel onClick={editReset}>
							Cancel
						</HSComp.AlertDialogCancel>
						<HSComp.AlertDialogAction
							variant="primary"
							danger
							onClick={() => {
								setEditDirty(false);
								editDismissedRef.current = true;
								setSaveError(null);
								editProceed?.();
							}}
						>
							Leave
						</HSComp.AlertDialogAction>
					</HSComp.AlertDialogFooter>
				</HSComp.AlertDialogContent>
			</HSComp.AlertDialog>
		</>
	);

	if (isViewDefinition) {
		return (
			<ViewDefinitionProvider
				id={id}
				initialResource={initialResource}
				onCreated={onCreated}
				onDeleted={onDeleted}
			>
				{content}
			</ViewDefinitionProvider>
		);
	}

	if (isLibrary) {
		return (
			<SQLQueryProvider
				initialResource={initialResource}
				onCreated={onCreated}
				onDeleted={onDeleted}
			>
				{content}
			</SQLQueryProvider>
		);
	}

	if (isAccessPolicy) {
		return (
			<AccessPolicyProvider id={id} initialResource={initialResource}>
				{content}
			</AccessPolicyProvider>
		);
	}

	if (isValueSet) {
		return (
			<ValueSetProvider initialResource={initialResource}>
				{content}
			</ValueSetProvider>
		);
	}

	if (isCodeSystem) {
		return (
			<CodeSystemProvider initialResource={initialResource}>
				{content}
			</CodeSystemProvider>
		);
	}

	if (isConceptMap) {
		return (
			<ConceptMapProvider initialResource={initialResource}>
				{content}
			</ConceptMapProvider>
		);
	}

	return content;
};
