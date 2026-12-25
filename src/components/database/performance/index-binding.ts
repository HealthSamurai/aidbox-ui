import type { SearchParamIndex } from "../../SearchParameter/types";

/** An index as Postgres has it, from the catalog. */
export type DbIndex = {
	table_name: string;
	name: string;
	/** Access method: `btree`, `gin`, ... */
	method: string;
	/** `pg_get_indexdef`: the full CREATE INDEX statement. */
	definition: string;
	size_bytes: number;
	scans: number;
	/** False for an index left by a cancelled or failed `CREATE INDEX CONCURRENTLY`. */
	valid: boolean;
	/** Primary key or unique constraint: it is there for integrity, whatever its scan count. */
	is_unique: boolean;
	building: boolean;
};

/**
 * Reduces a CREATE INDEX statement to what the index is built on, so that the statement
 * Aidbox suggests and the one Postgres prints for the same index compare equal.
 *
 * Postgres rewrites what it stores: it drops the index name's quotes and the table
 * qualification of columns, prints `CAST(x AS t)` as `x::t`, adds casts to literals,
 * re-spaces jsonb literals and omits the default operator class.
 */
export function normalizeIndexDef(definition: string): string {
	return definition
		.slice(definition.search(/\busing\b/i))
		.toLowerCase()
		.replace(/"/g, "")
		.replace(/\bcast\b/g, "")
		.replace(/\bas [a-z_]+(\[\])?/g, "")
		.replace(/::[a-z_]+(\[\])?/g, "")
		.replace(/\b[a-z_][a-z0-9_]*\./g, "")
		.replace(/\bjsonb_ops\b/g, "")
		.replace(/[\s()]/g, "");
}

/**
 * The real index that implements a candidate: same name, or the same definition under another name
 * (an index created by hand, or by a migration with its own naming).
 */
export function findDbIndex(
	candidate: SearchParamIndex,
	indexes: DbIndex[],
): DbIndex | undefined {
	const table = candidate.base.toLowerCase();
	const wanted = normalizeIndexDef(candidate.definition);
	return indexes.find(
		(i) =>
			i.table_name === table &&
			(i.name === candidate.name || normalizeIndexDef(i.definition) === wanted),
	);
}

/**
 * Search parameters each real index serves, by index name.
 * `candidatesByCode` holds the candidates Aidbox suggests for every parameter of one resource type.
 */
export function bindIndexes(
	indexes: DbIndex[],
	candidatesByCode: Map<string, SearchParamIndex[]>,
): Map<string, string[]> {
	const bound = new Map<string, string[]>();
	for (const [code, candidates] of candidatesByCode) {
		const served = new Set(
			candidates.map((c) => findDbIndex(c, indexes)?.name),
		);
		for (const name of served) {
			if (name) bound.set(name, [...(bound.get(name) ?? []), code]);
		}
	}
	return bound;
}

/** Never scanned and not there for integrity: a candidate for removal. */
export const isUnused = (index: DbIndex) =>
	index.scans === 0 && !index.is_unique && index.valid && !index.building;

/** `GIN`, `btree`, or `trigram` for a GIN index over trigrams. */
export function indexKind(index: DbIndex): string {
	if (index.definition.includes("gin_trgm_ops")) return "trigram";
	return index.method === "gin" ? "GIN" : index.method;
}
