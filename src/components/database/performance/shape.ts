import type { IndexCandidate } from "../../../api/performance";

const DEFAULT_SUBTYPE = "fhir/default";

/**
 * One key of a recorded search shape.
 * `code` and `subtype` are null when the key cannot be matched to an index:
 * a chain (`subject:Patient.name`), `_has`, or something that is not a parameter name.
 */
export type ShapeParam = {
	key: string;
	code: string | null;
	subtype: string | null;
};

/** Splits a shape key into the search parameter code and the candidate subtype that serves it. */
export function parseShapeKey(key: string): ShapeParam {
	const unmatched = { key, code: null, subtype: null };
	if (key.startsWith("_has:") || key.includes(".")) return unmatched;
	const [code, modifier] = key.split(":");
	if (!code || !/^[A-Za-z_]/.test(code)) return unmatched;
	// `subject:Patient` only narrows the reference target, the index is the same.
	const isTypeModifier = modifier !== undefined && /^[A-Z]/.test(modifier);
	const subtype =
		modifier === undefined || isTypeModifier
			? DEFAULT_SUBTYPE
			: `fhir.modifier/${modifier}`;
	return { key, code, subtype };
}

/** `Observation?code&subject` */
export function formatShape(resourceType: string, params: string[]): string {
	return `${resourceType}?${params.join("&")}`;
}

/** Candidates that serve this exact form of the parameter (default or a given modifier). */
export function servingCandidates(
	param: ShapeParam,
	candidates: IndexCandidate[],
): IndexCandidate[] {
	return candidates.filter((c) =>
		c.subtypes.some((st) => (st ?? DEFAULT_SUBTYPE) === param.subtype),
	);
}

export type ParamCoverage = "covered" | "missing" | "unknown" | "loading";

/** `candidates` is undefined while the list for this parameter is still loading. */
export function paramCoverage(
	param: ShapeParam,
	candidates: IndexCandidate[] | undefined,
): ParamCoverage {
	if (!param.code) return "unknown";
	if (!candidates) return "loading";
	const serving = servingCandidates(param, candidates);
	if (serving.length === 0) return "unknown";
	return serving.some((c) => c.exists && !c.building) ? "covered" : "missing";
}

export type ShapeCoverage = "covered" | "partly" | "missing" | "unknown";

/** Coverage of a whole shape from its parameters; keys that cannot be analysed are left out. */
export function shapeCoverage(
	params: ParamCoverage[],
): ShapeCoverage | "loading" {
	if (params.includes("loading")) return "loading";
	const known = params.filter((p) => p !== "unknown");
	if (known.length === 0) return "unknown";
	const covered = known.filter((p) => p === "covered").length;
	if (covered === known.length) return "covered";
	return covered === 0 ? "missing" : "partly";
}

/** An index candidate together with the keys of the shape it serves. */
export type ShapeCandidate = IndexCandidate & { covers: string[] };

/**
 * Candidates for a whole shape. The same index suggested for several parameters
 * (one GIN on the resource serves every token and reference) becomes one row.
 * `candidatesOf` returns the list for a parameter code, undefined while it loads.
 */
export function shapeCandidates(
	params: string[],
	candidatesOf: (code: string) => IndexCandidate[] | undefined,
): ShapeCandidate[] {
	const byName = new Map<string, ShapeCandidate>();
	for (const key of params) {
		const param = parseShapeKey(key);
		if (!param.code) continue;
		for (const c of servingCandidates(param, candidatesOf(param.code) ?? [])) {
			const row = byName.get(c.name) ?? { ...c, covers: [] };
			row.covers.push(key);
			byName.set(c.name, row);
		}
	}
	return [...byName.values()].sort((a, b) => b.covers.length - a.covers.length);
}
