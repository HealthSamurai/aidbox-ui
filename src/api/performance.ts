import {
	type QueryClient,
	useMutation,
	useQueries,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { type AidboxClientR5, useAidboxClient } from "../AidboxClient";
import type { SearchParamDef } from "../components/database/performance/example-value";
import {
	type DbIndex,
	findDbIndex,
} from "../components/database/performance/index-binding";
import type { ExplainPlan } from "../components/database/performance/plan";
import { psqlRequest } from "../components/db-console/tables-view";
import type {
	SearchParamIndex,
	SearchParamShape,
} from "../components/SearchParameter/types";
import { rpc } from "./database";

/** Root of every query key of the Performance tab, so Refresh can invalidate them all. */
export const PERFORMANCE_KEY = ["database", "performance"] as const;

const SHAPES_LIMIT = 1000;

/**
 * Every recorded search shape, heaviest first.
 * Aidbox writes stats once a minute, so each read flushes the buffer first.
 */
export function fetchSearchShapes(
	client: AidboxClientR5,
): Promise<SearchParamShape[]> {
	return rpc(client, "aidbox.index/get-search-param-stats", {
		by: "shape",
		"order-by": "total-time-ms",
		"order-dir": "desc",
		limit: SHAPES_LIMIT,
		"flush-first": true,
	});
}

export function useSearchShapes(pollMs: number | false = false) {
	const client = useAidboxClient();
	return useQuery({
		queryKey: [...PERFORMANCE_KEY, "shapes"],
		queryFn: () => fetchSearchShapes(client),
		refetchInterval: pollMs,
		refetchOnWindowFocus: false,
	});
}

export type ParamRef = { resourceType: string; code: string };

export const paramRefKey = (ref: ParamRef) => `${ref.resourceType}:${ref.code}`;

/** Re-reads what the pages know about real indexes; call after an index is created, built or dropped. */
export function invalidateIndexQueries(queryClient: QueryClient) {
	queryClient.invalidateQueries({
		queryKey: [...PERFORMANCE_KEY, "db-indexes"],
	});
	queryClient.invalidateQueries({
		queryKey: [...PERFORMANCE_KEY, "candidates"],
	});
}

/** Refetch the state of indexes shown on build pages, e.g. after ANALYZE. */
export function invalidateBuildStatus(queryClient: QueryClient) {
	queryClient.invalidateQueries({
		queryKey: [...PERFORMANCE_KEY, "build-status"],
	});
}

const DB_INDEXES_SQL = `
SELECT t.relname AS table_name, c.relname AS name, am.amname AS method,
       pg_get_indexdef(i.indexrelid) AS definition,
       pg_relation_size(i.indexrelid)::float8 AS size_bytes,
       coalesce(s.idx_scan, 0)::float8 AS scans,
       i.indisvalid AS valid, (i.indisprimary OR i.indisunique) AS is_unique,
       EXISTS (SELECT 1 FROM pg_stat_progress_create_index p
               WHERE p.index_relid = i.indexrelid) AS building
FROM pg_index i
JOIN pg_class c ON c.oid = i.indexrelid
JOIN pg_class t ON t.oid = i.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace AND n.nspname = 'public'
JOIN pg_am am ON am.oid = c.relam
LEFT JOIN pg_stat_user_indexes s ON s.indexrelid = i.indexrelid`;

/** Every index of the public schema, as the catalog has it. */
export function useDbIndexes() {
	const client = useAidboxClient();
	return useQuery({
		queryKey: [...PERFORMANCE_KEY, "db-indexes"],
		queryFn: () =>
			psqlRequest<DbIndex>(client, DB_INDEXES_SQL, { readOnly: true }),
		staleTime: 30_000,
		refetchOnWindowFocus: false,
	});
}

export type ResourceTable = {
	table_name: string;
	approx_rows: number;
	table_bytes: number;
	history_bytes: number;
};

const RESOURCE_TABLES_SQL = `
SELECT c.relname AS table_name, c.reltuples::float8 AS approx_rows,
       pg_table_size(c.oid)::float8 AS table_bytes,
       pg_table_size(h.oid)::float8 AS history_bytes
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
JOIN pg_class h ON h.relnamespace = c.relnamespace AND h.relkind = 'r'
               AND h.relname = c.relname || '_history'
WHERE c.relkind = 'r' AND pg_relation_size(c.oid) > 0`;

/** Non-empty tables of the public schema that have a `_history` companion, that is, resource tables. */
export function useResourceTables() {
	const client = useAidboxClient();
	return useQuery({
		queryKey: [...PERFORMANCE_KEY, "resource-tables"],
		queryFn: () =>
			psqlRequest<ResourceTable>(client, RESOURCE_TABLES_SQL, {
				readOnly: true,
			}),
		refetchOnWindowFocus: false,
	});
}

/**
 * A candidate checked against the catalog.
 *
 * The RPC matches candidates to indexes by name only, and reports an INVALID index
 * (left by a cancelled `CREATE INDEX CONCURRENTLY`) as existing. Here `exists` means
 * "a valid index with this definition is in the database", under any name.
 */
export type IndexCandidate = SearchParamIndex & {
	invalid: boolean;
	/** The real index that implements the candidate; differs from `name` when matched by definition. */
	existingName: string | null;
};

function withCatalog(c: SearchParamIndex, indexes: DbIndex[]): IndexCandidate {
	const real = findDbIndex(c, indexes);
	// Not in our snapshot of the catalog: trust the RPC, it may be newer.
	if (!real)
		return { ...c, invalid: false, existingName: c.exists ? c.name : null };
	const building = c.building || real.building;
	return {
		...c,
		exists: real.valid,
		building,
		invalid: !real.valid && !building,
		existingName: real.name,
		size_bytes: real.size_bytes,
		scans: real.scans,
	};
}

/**
 * Index candidates Aidbox suggests for each search parameter, keyed by `paramRefKey`.
 * The backend answers one parameter per call; a parameter is absent until its call returns.
 */
export function useIndexCandidates(
	refs: ParamRef[],
): Map<string, IndexCandidate[]> {
	const client = useAidboxClient();
	const dbIndexes = useDbIndexes().data;
	return useQueries({
		queries: refs.map((ref) => ({
			queryKey: [...PERFORMANCE_KEY, "candidates", ref.resourceType, ref.code],
			queryFn: async () =>
				(await rpc<SearchParamIndex[] | null>(
					client,
					"aidbox.index/list-search-param-indexes",
					{ "resource-type": ref.resourceType, "search-param": ref.code },
				)) ?? [],
			staleTime: 30_000,
			refetchOnWindowFocus: false,
			retry: false,
		})),
		combine: (results) => {
			const byParam = new Map<string, IndexCandidate[]>();
			if (!dbIndexes) return byParam;
			results.forEach((result, i) => {
				const ref = refs[i];
				if (!ref || !result.data) return;
				byParam.set(
					paramRefKey(ref),
					result.data.map((c) => withCatalog(c, dbIndexes)),
				);
			});
			return byParam;
		},
	});
}

/** SearchParameter definitions of a resource type, keyed by code. */
export function useSearchParamDefs(resourceType: string) {
	const client = useAidboxClient();
	return useQuery({
		queryKey: [...PERFORMANCE_KEY, "search-param-defs", resourceType],
		queryFn: async () => {
			const res = await client.rawRequest({
				method: "GET",
				url: `/fhir/SearchParameter?base=${resourceType}&_count=500&_elements=id,code,type,expression`,
				headers: { Accept: "application/json" },
			});
			const bundle = (await res.response.json()) as {
				entry?: { resource: SearchParamDef }[];
			};
			return Object.fromEntries(
				(bundle.entry ?? []).map((e) => [e.resource.code, e.resource]),
			);
		},
		staleTime: 5 * 60_000,
		refetchOnWindowFocus: false,
	});
}

/**
 * One stored resource of the type, as a source of realistic example values.
 * Picked by id through SQL and then read, so that it does not add a search to the statistics.
 */
export function useSampleResource(resourceType: string) {
	const client = useAidboxClient();
	return useQuery({
		queryKey: [...PERFORMANCE_KEY, "sample-resource", resourceType],
		queryFn: async () => {
			const rows = await psqlRequest<{ id: string }>(
				client,
				`SELECT id FROM "${resourceType.toLowerCase()}" LIMIT 1`,
				{ readOnly: true },
			);
			const id = rows[0]?.id;
			if (!id) return null;
			const res = await client.rawRequest({
				method: "GET",
				url: `/fhir/${resourceType}/${id}`,
				headers: { Accept: "application/json" },
			});
			return (await res.response.json()) as Record<string, unknown>;
		},
		staleTime: 5 * 60_000,
		refetchOnWindowFocus: false,
		retry: false,
	});
}

export type ExplainResult = {
	/** SQL of the search followed by its parameters. */
	query: [string, ...unknown[]];
	plan: ExplainPlan;
};

/** Runs a FHIR search with `_explain=analyze` and returns the plan as JSON. */
export function useExplain() {
	const client = useAidboxClient();
	return useMutation({
		mutationFn: async (searchPath: string): Promise<ExplainResult> => {
			const res = await client.rawRequest({
				method: "GET",
				url: `${searchPath}&_explain=analyze,format-json`,
				headers: { Accept: "application/json" },
			});
			const json = await res.response.json();
			if (!Array.isArray(json.plan))
				throw new Error(
					`Aidbox returned no query plan (HTTP ${res.response.status})`,
				);
			return json as ExplainResult;
		},
	});
}

/**
 * Runs a FHIR search as an ordinary request, so that it lands in the search statistics:
 * Aidbox does not count `_explain` runs.
 */
export function useRunSearch() {
	const client = useAidboxClient();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (searchPath: string) =>
			client.rawRequest({
				method: "GET",
				url: searchPath,
				headers: { Accept: "application/json" },
			}),
		onSuccess: () =>
			queryClient.invalidateQueries({
				queryKey: [...PERFORMANCE_KEY, "shapes"],
			}),
	});
}

/**
 * Deletes the accumulated statistics of exactly the given shapes; other shapes are not touched.
 * Counters start from zero for every user and cannot be restored.
 */
export function useResetShapeStats() {
	const client = useAidboxClient();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (shapes: SearchParamShape[]) => {
			for (const shape of shapes)
				await rpc(client, "aidbox.index/reset-search-param-stats", {
					"resource-type": shape.resource_type,
					"search-params": shape.search_params,
				});
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: [...PERFORMANCE_KEY, "shapes"],
			});
			queryClient.invalidateQueries({
				queryKey: ["database", "search-param-stats"],
			});
		},
	});
}

/**
 * Drops an index with `DROP INDEX CONCURRENTLY`, the same action as on the SearchParameter Indexes tab.
 * Aidbox only drops an index that is a candidate for the given search parameter.
 */
export function useDropIndex() {
	const client = useAidboxClient();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (vars: {
			resourceType: string;
			searchParam: string;
			index: string;
		}) =>
			rpc(client, "aidbox.index/drop-search-param-index", {
				"resource-type": vars.resourceType,
				"search-param": vars.searchParam,
				"index-name": vars.index,
			}),
		// Not awaited: the caller moves on as soon as the index is dropped.
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: PERFORMANCE_KEY });
		},
	});
}

export type PreBuildChecks = {
	approx_rows: number;
	table_bytes: number;
	/** Client transactions open for more than a minute; `CREATE INDEX CONCURRENTLY` waits for them. */
	long_transactions: number;
	longest_transaction_s: number;
	replicas: number;
	max_replay_lag_s: number;
	vacuum_running: boolean;
	index_build_running: boolean;
};

const preBuildChecksSql = (table: string) => `
SELECT c.reltuples::float8 AS approx_rows, pg_table_size(c.oid)::float8 AS table_bytes,
       tx.long_transactions, tx.longest_transaction_s, rep.replicas, rep.max_replay_lag_s,
       EXISTS (SELECT 1 FROM pg_stat_progress_vacuum v WHERE v.relid = c.oid) AS vacuum_running,
       EXISTS (SELECT 1 FROM pg_stat_progress_create_index p WHERE p.relid = c.oid) AS index_build_running
FROM pg_class c,
     (SELECT count(*)::int AS long_transactions,
             coalesce(max(extract(epoch FROM now() - xact_start)), 0)::float8 AS longest_transaction_s
      FROM pg_stat_activity
      WHERE backend_type = 'client backend' AND pid <> pg_backend_pid()
        AND xact_start < now() - interval '1 minute') tx,
     (SELECT count(*)::int AS replicas,
             coalesce(max(extract(epoch FROM replay_lag)), 0)::float8 AS max_replay_lag_s
      FROM pg_stat_replication) rep
WHERE c.oid = to_regclass(quote_ident(${sqlString(table)}))`;

/** Read-only facts about a table that matter before an index build; null when the table is not found. */
export function usePreBuildChecks(table: string) {
	const client = useAidboxClient();
	return useQuery({
		queryKey: [...PERFORMANCE_KEY, "pre-build", table],
		queryFn: async () => {
			const rows = await psqlRequest<PreBuildChecks>(
				client,
				preBuildChecksSql(table),
				{ readOnly: true },
			);
			return rows[0] ?? null;
		},
		refetchInterval: 10_000,
		refetchOnWindowFocus: false,
	});
}

export type BuildProgress = {
	phase: string;
	blocks_done: number;
	blocks_total: number;
	tuples_done: number;
	tuples_total: number;
	pid: number;
	elapsed_s: number;
};

export type IndexState = {
	/** False for an index left behind by a cancelled or failed `CREATE INDEX CONCURRENTLY`. */
	valid: boolean;
	size_bytes: number;
	scans: number;
	table_name: string;
	/** Last manual or automatic ANALYZE of the table, ISO 8601 in UTC. */
	analyzed_at: string | null;
};

export type IndexBuildStatus = {
	/** The running build, null when Postgres is not building this index. */
	progress: BuildProgress | null;
	/** The index as it is in the catalog, null when it does not exist. */
	index: IndexState | null;
	/** When this was read, ms since epoch. Differs on every poll, so the page re-renders as time passes. */
	checkedAt: number;
};

const sqlString = (value: string) => `'${value.replace(/'/g, "''")}'`;

const buildProgressSql = (index: string) => `
SELECT p.phase, p.blocks_done::float8 AS blocks_done, p.blocks_total::float8 AS blocks_total,
       p.tuples_done::float8 AS tuples_done, p.tuples_total::float8 AS tuples_total,
       p.pid, extract(epoch FROM now() - a.query_start)::float8 AS elapsed_s
FROM pg_stat_progress_create_index p
JOIN pg_stat_activity a ON a.pid = p.pid
WHERE p.index_relid = to_regclass(quote_ident(${sqlString(index)}))`;

const indexStateSql = (index: string) => `
SELECT i.indisvalid AS valid, pg_relation_size(i.indexrelid)::float8 AS size_bytes,
       coalesce(s.idx_scan, 0)::float8 AS scans, i.indrelid::regclass::text AS table_name,
       to_char(greatest(t.last_analyze, t.last_autoanalyze) AT TIME ZONE 'UTC',
               'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS analyzed_at
FROM pg_index i
LEFT JOIN pg_stat_user_indexes s ON s.indexrelid = i.indexrelid
LEFT JOIN pg_stat_user_tables t ON t.relid = i.indrelid
WHERE i.indexrelid = to_regclass(quote_ident(${sqlString(index)}))`;

/** Build progress and catalog state of an index; polled every 2 s, every 10 s once the index is valid and nothing is building. */
export function useIndexBuildStatus(index: string) {
	const client = useAidboxClient();
	return useQuery({
		queryKey: [...PERFORMANCE_KEY, "build-status", index],
		queryFn: async (): Promise<IndexBuildStatus> => {
			const [progress, state] = await Promise.all([
				psqlRequest<BuildProgress>(client, buildProgressSql(index), {
					readOnly: true,
				}),
				psqlRequest<IndexState>(client, indexStateSql(index), {
					readOnly: true,
				}),
			]);
			return {
				progress: progress[0] ?? null,
				index: state[0] ?? null,
				checkedAt: Date.now(),
			};
		},
		refetchInterval: (query) => {
			const status = query.state.data;
			return status?.index?.valid && !status.progress ? 10_000 : 2000;
		},
		refetchOnWindowFocus: false,
	});
}
