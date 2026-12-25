import { useLocalStorage } from "../../../hooks/useLocalStorage";
import type { SearchParamShape } from "../../SearchParameter/types";
import type { PlanSummary } from "./plan";

/**
 * What the browser remembers about an index build started from the advisor.
 * Kept in localStorage so the "before" numbers survive a reload; search statistics are never reset for this.
 */
export type BuildRecord = {
	index: string;
	/** Resource type whose table the index is built on. */
	base: string;
	/** A search parameter this index is a candidate for; the Drop action is addressed by it. */
	searchParam: string;
	definition: string;
	/** The search shape the build was started from. */
	resourceType: string;
	params: string[];
	/** The example request, when all its values were filled in. */
	searchPath: string | null;
	startedAt: string;
	/** `_explain=analyze` of the example request before the build, if it was run. */
	before: PlanSummary | null;
	/** Statistics of every shape at the moment Create was clicked. */
	statsBefore: SearchParamShape[];
	/** Set when the page first sees the finished index. */
	builtAt?: string;
	/** Statistics of every shape at that moment; calls after it are the "after" sample. */
	statsAtBuilt?: SearchParamShape[];
};

export const sameShape = (a: SearchParamShape, b: SearchParamShape) =>
	a.resource_type === b.resource_type &&
	a.search_params.join("&") === b.search_params.join("&");

/**
 * The shape as it was in `atBuilt`, the point its later calls are counted from.
 * Counters only grow, so a shape that now has fewer calls or less time than then
 * had its statistics reset in between: everything it has now was made after.
 */
function baseline(shape: SearchParamShape, atBuilt: SearchParamShape[]) {
	const then = atBuilt.find((s) => sameShape(s, shape));
	const wasReset =
		then &&
		(shape.calls < then.calls || shape.total_time_ms < then.total_time_ms);
	return wasReset ? undefined : then;
}

/** Calls of a shape made after the `atBuilt` statistics were taken, and their mean time. */
export function callsSince(
	shape: SearchParamShape,
	atBuilt: SearchParamShape[],
): { calls: number; meanMs: number } | null {
	const then = baseline(shape, atBuilt);
	const calls = shape.calls - (then?.calls ?? 0);
	const timeMs = shape.total_time_ms - (then?.total_time_ms ?? 0);
	return calls > 0 ? { calls, meanMs: timeMs / calls } : null;
}

export type SinceBuild = {
	index: string;
	calls: number;
	meanMs: number;
	/**
	 * Mean time of the shape at the moment the index was built.
	 * Undefined when it had no calls then or its statistics were reset since: all its calls are "after".
	 */
	beforeMeanMs: number | undefined;
};

/**
 * Calls of a shape made after the latest of `indexes` was built from this browser.
 * Search statistics are cumulative, so this is the only way to see the time with the index.
 */
export function sinceBuild(
	shape: SearchParamShape,
	indexes: string[],
	records: Record<string, BuildRecord>,
): SinceBuild | null {
	const latest = indexes
		.flatMap((name) => records[name] ?? [])
		.filter((r) => r.statsAtBuilt && r.base === shape.resource_type)
		.sort((a, b) => (b.builtAt ?? "").localeCompare(a.builtAt ?? ""))[0];
	if (!latest?.statsAtBuilt) return null;
	const after = callsSince(shape, latest.statsAtBuilt);
	if (!after) return null;
	return {
		...after,
		index: latest.index,
		beforeMeanMs: baseline(shape, latest.statsAtBuilt)?.mean_time_ms,
	};
}

const BUILDS_KEY = "aidbox-index-advisor-builds";

/** Build records keyed by index name. */
export function useBuildRecords() {
	const [records, setRecords] = useLocalStorage<Record<string, BuildRecord>>({
		key: BUILDS_KEY,
		getInitialValueInEffect: false,
		defaultValue: {},
	});
	const save = (record: BuildRecord) =>
		setRecords((prev) => ({ ...prev, [record.index]: record }));
	return { records, save };
}
