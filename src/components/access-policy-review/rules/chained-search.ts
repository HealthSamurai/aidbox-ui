import { severityByCaller } from "./callers.ts";
import {
	acceptsQuery,
	GET_SEARCH,
	onlyDefinitions,
	opensSearch,
	POST_SEARCH,
} from "./matcho.ts";
import { finding, type RuleInput } from "./rule-input.ts";
import { type MatchoNode, matchoNodes, type NodeAt, type Way } from "./tree.ts";
import type { Finding, Severity } from "./types.ts";

/** A reverse and a forward chain, each also with its name percent-encoded. */
const CHAINED_QUERIES = [
	"_has:Observation:subject:code=x",
	"%5Fhas:Observation:subject:code=x",
	"subject:Patient.name=x",
	"subject:Patient%2Ename=x",
];

const SQL_READS_NAMES = /query-string|\{\{!?\s*params\s*\}\}/;
const SCHEMA_READS_NAMES = /"(propertyNames|patternProperties|query-string)"/;

/** The leaf compares the parameter names with a pattern, so it can refuse a chain. */
function readsParamNames({ node }: NodeAt): boolean {
	if (node.engine === "sql") return SQL_READS_NAMES.test(node.sql?.query ?? "");
	return (
		node.engine === "json-schema" &&
		SCHEMA_READS_NAMES.test(JSON.stringify(node.schema))
	);
}

/** One step below AP013, which returns the records: the answer here is yes or no. */
function chainSeverity(
	input: RuleInput,
	way: Way,
	nodes: MatchoNode[],
): Severity {
	const oneCaller = severityByCaller(input, way) === "medium";
	return oneCaller || onlyDefinitions(nodes) ? "info" : "medium";
}

/**
 * AP030: the search accepts chained parameters (`_has` and `subject:Patient.name`),
 * which filter by records of other types, so the caller can test what they hold.
 * No setting covers them, and matcho cannot refuse a name with a variable part.
 */
export function chainedSearch(input: RuleInput, way: Way): Finding[] {
	const nodes = way.some(readsParamNames) ? [] : matchoNodes(way);
	if (nodes.length === 0) return [];
	const byGet =
		opensSearch(input.scope, nodes, GET_SEARCH) &&
		acceptsQuery(nodes, CHAINED_QUERIES);
	if (!byGet && !opensSearch(input.scope, nodes, POST_SEARCH)) return [];
	const at = nodes.find(({ pattern }) => "uri" in pattern) ?? nodes[0];
	const severity = chainSeverity(input, way, nodes);
	return [finding(input, "AP030", severity, at?.path ?? [])];
}
