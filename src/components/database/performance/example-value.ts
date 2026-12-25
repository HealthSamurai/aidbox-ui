/** What the page needs from a SearchParameter resource to build an example value. */
export type SearchParamDef = {
	id: string;
	code: string;
	type: string;
	expression?: string;
};

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null;

const text = (v: unknown): string =>
	typeof v === "string" || typeof v === "number" || typeof v === "boolean"
		? String(v)
		: "";

function firstOf(v: unknown): unknown {
	return Array.isArray(v) ? v[0] : v;
}

function tokenValue(node: Json): string {
	const coding = firstOf(node.coding);
	if (isObject(coding)) return text(coding.code);
	// Coding has `code`; Identifier and ContactPoint have `value`.
	return text(node.code) || text(node.value);
}

function stringValue(node: Json): string {
	// HumanName, then Address, then anything with a display text.
	return (
		text(node.family) ||
		text(firstOf(node.given)) ||
		text(node.city) ||
		text(node.text)
	);
}

function dateValue(node: unknown): string {
	const value = isObject(node) ? text(node.start) : text(node);
	return value.slice(0, 10);
}

/** Turns the element a SearchParameter points at into a value usable in a search URL. */
function toSearchValue(type: string, node: unknown): string {
	if (type === "date") return dateValue(node);
	if (!isObject(node)) return text(node);
	if (type === "reference") return text(node.reference);
	if (type === "token") return tokenValue(node);
	if (type === "string") return stringValue(node);
	if (type === "quantity" || type === "number") return text(node.value);
	return "";
}

/**
 * A real value for the search parameter, taken from `resource` by the parameter's FHIRPath expression.
 * Returns an empty string when the expression cannot be evaluated or the resource has no such element.
 */
export async function exampleValue(
	resource: Json,
	param: SearchParamDef,
): Promise<string> {
	if (!param.expression) return "";
	const [fhirpath, model] = await Promise.all([
		import("fhirpath"),
		import("fhirpath/fhir-context/r4/index.js"),
	]);
	// The client-side engine cannot resolve references; for an example value any target will do.
	const expression = param.expression.replace(
		/\.where\(resolve\(\) is \w+\)/g,
		"",
	);
	try {
		const nodes = fhirpath.default.evaluate(
			resource,
			expression,
			undefined,
			model.default,
		);
		return toSearchValue(param.type, firstOf(nodes));
	} catch {
		// Not every FHIRPath function is supported by the client-side engine.
		return "";
	}
}
