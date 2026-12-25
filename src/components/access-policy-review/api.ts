import { ErrorResponse } from "@health-samurai/aidbox-client";
import {
	keepPreviousData,
	type QueryClient,
	useQuery,
} from "@tanstack/react-query";
import { type AidboxClientR5, useAidboxClient } from "../../AidboxClient";
import { isSystemPolicy, linkReferences, referenceId } from "./rules/audience";
import {
	identityRequest,
	needsFallback,
	type ProbeStep,
	probePlan,
} from "./rules/probes";
import type { AccessPolicy, ProbeResults, ReviewContext } from "./rules/types";

const REVIEW_QUERY_KEY = ["access-policy-review"];
const PAGE_SIZE = 1000;

/** Settings that change what a policy opens. */
const RULE_SETTINGS = [
	"fhir.search.authorize-inline-requests",
	"module.graphql.access-control",
	"fhir.aidbox-format-api.enabled",
];

export interface PolicyData {
	policies: AccessPolicy[];
	/** Number of policies on the server; more than `policies.length` if the page is full. */
	total: number;
	ctx: ReviewContext;
}

/** Probe results of one policy with the version they were taken for. */
export interface ProbeRun {
	versionId: string | undefined;
	/** Undefined when the simulated requests of this policy failed. */
	results: ProbeResults | undefined;
}

interface Bundle<T> {
	total?: number;
	entry?: { resource: T }[];
}

async function getJson<T>(client: AidboxClientR5, url: string): Promise<T> {
	const { response } = await client.rawRequest({
		method: "GET",
		url,
		headers: { Accept: "application/json" },
	});
	return (await response.json()) as T;
}

/** Values of one field of every resource of a type; undefined if the full list is not known. */
async function listField(
	client: AidboxClientR5,
	resourceType: string,
	field: "id" | "name",
): Promise<string[] | undefined> {
	const url = `/fhir/${resourceType}?_count=${PAGE_SIZE}&_elements=${field}`;
	const bundle = await getJson<Bundle<Record<string, string>>>(
		client,
		url,
	).catch(() => undefined);
	const entries = bundle?.entry ?? [];
	if (!bundle || (bundle.total ?? 0) > entries.length) return undefined;
	return entries.flatMap(({ resource }) => resource[field] ?? []);
}

/** True or false for found and 404; undefined when the answer is unknown. */
async function operationExists(client: AidboxClientR5, id: string) {
	try {
		await getJson(client, `/fhir/Operation/${id}?_elements=id`);
		return true;
	} catch (error) {
		const status =
			error instanceof ErrorResponse
				? error.responseWithMeta.response.status
				: undefined;
		return status === 404 ? false : undefined;
	}
}

/** Linked operations that exist; there are hundreds of operations, so only these are asked. */
async function existingOperations(
	client: AidboxClientR5,
	policies: AccessPolicy[],
): Promise<string[] | undefined> {
	const ids = [
		...new Set(
			policies
				.filter((policy) => !isSystemPolicy(policy))
				.flatMap(linkReferences)
				.filter((reference) => reference.startsWith("Operation/"))
				.map(referenceId),
		),
	];
	const found = await Promise.all(ids.map((id) => operationExists(client, id)));
	if (found.includes(undefined)) return undefined;
	return ids.filter((_id, index) => found[index]);
}

async function fetchSettings(
	client: AidboxClientR5,
): Promise<ReviewContext["settings"]> {
	const entries = await Promise.all(
		RULE_SETTINGS.map(async (name) => {
			const setting = await getJson<{ value: unknown }>(
				client,
				`/api/v1/settings/introspect/${name}`,
			).catch(() => undefined);
			return setting ? [[name, setting.value] as const] : [];
		}),
	);
	return Object.fromEntries(entries.flat());
}

/** The version decides what Aidbox checks by itself; undefined when it cannot be read. */
async function fetchVersion(client: AidboxClientR5) {
	const info = await getJson<{ version?: string }>(client, "/$version").catch(
		() => undefined,
	);
	return info?.version;
}

/**
 * `link` of every policy as Aidbox stores it. The FHIR API shows every link as
 * a reference; only the Aidbox format API shows one that was saved unresolved.
 * Undefined when that API is off.
 */
async function storedLinks(
	client: AidboxClientR5,
): Promise<Record<string, unknown> | undefined> {
	const url = `/AccessPolicy?_count=${PAGE_SIZE}&_elements=id,link`;
	const bundle = await getJson<Bundle<{ id: string; link?: unknown }>>(
		client,
		url,
	).catch(() => undefined);
	if (!bundle) return undefined;
	return Object.fromEntries(
		(bundle.entry ?? []).map(({ resource }) => [resource.id, resource.link]),
	);
}

async function fetchPolicyData(client: AidboxClientR5): Promise<PolicyData> {
	const bundle = await getJson<Bundle<AccessPolicy>>(
		client,
		`/fhir/AccessPolicy?_count=${PAGE_SIZE}`,
	);
	const policies = (bundle.entry ?? []).map((entry) => entry.resource);
	const [settings, Client, User, roleNames, Operation, rawLinks, version] =
		await Promise.all([
			fetchSettings(client),
			listField(client, "Client", "id"),
			listField(client, "User", "id"),
			listField(client, "Role", "name"),
			existingOperations(client, policies),
			storedLinks(client),
			fetchVersion(client),
		]);
	return {
		policies,
		total: bundle.total ?? policies.length,
		ctx: {
			settings,
			existing: { Client, User, roleNames, Operation },
			rawLinks,
			version,
		},
	};
}

/** Evaluate the policy on the simulated requests of one identity with /auth/test-policy. */
async function runStep(
	client: AidboxClientR5,
	policy: AccessPolicy,
	{ identity, probes }: ProbeStep,
): Promise<[string, Record<string, boolean>]> {
	const passed = await Promise.all(
		probes.map(async (probe) => {
			const request = {
				...probe.request,
				operation: { id: probe.op },
				...identityRequest(identity),
			};
			const { response } = await client.rawRequest({
				method: "POST",
				url: "/auth/test-policy",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ request, policy }),
			});
			const body = (await response.json()) as {
				result?: { "eval-result"?: unknown };
			};
			return [probe.id, body.result?.["eval-result"] === true] as const;
		}),
	);
	return [identity, Object.fromEntries(passed)];
}

async function probePolicy(
	client: AidboxClientR5,
	policy: AccessPolicy,
): Promise<ProbeResults> {
	const plan = probePlan(policy);
	const run = async (steps: ProbeStep[]) =>
		Object.fromEntries(
			await Promise.all(steps.map((step) => runStep(client, policy, step))),
		);
	const results = await run(plan.first);
	if (!needsFallback(plan, results)) return results;
	return { ...results, ...(await run(plan.fallback)) };
}

/**
 * Policies go one after another (a probe of an SQL policy runs its query on the
 * database), the requests of one policy together. A policy whose requests fail
 * gets no results and does not stop the others.
 */
async function probePolicies(
	client: AidboxClientR5,
	policies: AccessPolicy[],
	signal: AbortSignal,
): Promise<Record<string, ProbeRun>> {
	const runs: Record<string, ProbeRun> = {};
	for (const policy of policies) {
		if (signal.aborted) break;
		runs[policy.id] = {
			versionId: policy.meta?.versionId,
			results: await probePolicy(client, policy).catch(() => undefined),
		};
	}
	return runs;
}

/** All policies with the data the rules need; one request set shared by the tab and the sidebar. */
export function usePolicyData(options: { refetchOnMount: boolean }) {
	const client = useAidboxClient();
	return useQuery({
		queryKey: [...REVIEW_QUERY_KEY, "policies"],
		queryFn: () => fetchPolicyData(client),
		staleTime: Number.POSITIVE_INFINITY,
		refetchOnMount: options.refetchOnMount ? "always" : false,
		refetchOnWindowFocus: false,
		retry: false,
	});
}

/**
 * Results of simulated requests; runs only when enabled. Cached by the versions
 * of the policies, so reopening the tab does not repeat the requests.
 */
export function usePolicyProbes(
	policies: AccessPolicy[] | undefined,
	enabled: boolean,
) {
	const client = useAidboxClient();
	const versions = (policies ?? [])
		.map((policy) => `${policy.id}@${policy.meta?.versionId}`)
		.join(" ");
	return useQuery({
		queryKey: [...REVIEW_QUERY_KEY, "probes", versions],
		queryFn: ({ signal }) => probePolicies(client, policies ?? [], signal),
		enabled: enabled && policies !== undefined,
		staleTime: Number.POSITIVE_INFINITY,
		placeholderData: keepPreviousData,
		refetchOnWindowFocus: false,
		retry: false,
	});
}

/** Call after an AccessPolicy is saved or deleted: the review is stale. */
export function invalidateAccessPolicyReview(queryClient: QueryClient) {
	queryClient.invalidateQueries({
		queryKey: [...REVIEW_QUERY_KEY, "policies"],
	});
}

/** Load the policies again and repeat the simulated requests. */
export function refreshAccessPolicyReview(queryClient: QueryClient) {
	queryClient.invalidateQueries({ queryKey: REVIEW_QUERY_KEY });
}
