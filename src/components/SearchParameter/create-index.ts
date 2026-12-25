import type { AidboxClientR5 } from "../../AidboxClient";

/**
 * Starts an index build and returns at once.
 *
 * `CREATE INDEX CONCURRENTLY` rejects transactions, hence `Aidbox-Sql-Autocommit`.
 * `Aidbox-Sql-Async` hands the statement to Aidbox's async-api scheduler, so the call
 * answers `202` before Postgres has started and the browser does not hold a connection
 * open for the whole build. Progress is read from `pg_stat_progress_create_index`.
 */
export async function startIndexBuild(
	client: AidboxClientR5,
	statement: string,
): Promise<void> {
	const res = await client.rawRequest({
		method: "POST",
		url: "/$psql",
		headers: {
			"Content-Type": "application/json",
			"Aidbox-Sql-Autocommit": "true",
			"Aidbox-Sql-Async": "true",
		},
		body: JSON.stringify({ query: statement }),
	});
	if (!res.response.ok)
		throw new Error(`HTTP ${res.response.status} from /$psql`);
}
