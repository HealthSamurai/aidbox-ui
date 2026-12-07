import {
	type ASTNode,
	type FieldNode,
	type FragmentDefinitionNode,
	type GraphQLSchema,
	Kind,
	print,
	type SelectionNode,
	type SelectionSetNode,
	TypeInfo,
	visit,
	visitWithTypeInfo,
} from "graphql";
import { parseWithoutComments } from "./editor";

type Fragments = ReadonlyMap<string, FragmentDefinitionNode>;

function spreadNames(node: ASTNode): Set<string> {
	const names = new Set<string>();
	visit(node, {
		FragmentSpread: (spread) => {
			names.add(spread.name.value);
		},
	});
	return names;
}

/**
 * Throws on a spread of an unknown fragment, which would be left dangling, and
 * on a fragment that spreads itself, which would be inlined forever.
 */
function checkSpreads(node: ASTNode, fragments: Fragments) {
	for (const name of spreadNames(node)) {
		if (!fragments.has(name)) throw new Error(`Unknown fragment "${name}"`);
	}
	const checked = new Set<string>();
	const path = new Set<string>();
	const walk = (name: string) => {
		if (checked.has(name)) return;
		if (path.has(name)) throw new Error(`Fragment "${name}" spreads itself`);
		path.add(name);
		const fragment = fragments.get(name);
		if (fragment) {
			for (const next of spreadNames(fragment.selectionSet)) walk(next);
		}
		path.delete(name);
		checked.add(name);
	};
	for (const name of fragments.keys()) walk(name);
}

/**
 * The selections with the fragment spreads inlined. A spread becomes an inline
 * fragment, keeping the spread's directives; an inline fragment without
 * directives on the type of the selection set becomes its fields. A fragment
 * spread twice in a selection set is inlined once.
 */
function inlineSpreads(
	selections: readonly SelectionNode[],
	parentType: string | undefined,
	fragments: Fragments,
): SelectionNode[] {
	const spread = new Set<string>();
	return selections.flatMap((selection): SelectionNode[] => {
		let node = selection;
		if (node.kind === Kind.FRAGMENT_SPREAD) {
			const name = node.name.value;
			const fragment = fragments.get(name);
			if (!fragment) return [node];
			if (!node.directives?.length) {
				if (spread.has(name)) return [];
				spread.add(name);
			}
			node = {
				kind: Kind.INLINE_FRAGMENT,
				typeCondition: fragment.typeCondition,
				directives: node.directives,
				selectionSet: fragment.selectionSet,
			};
		}
		if (node.kind === Kind.INLINE_FRAGMENT && !node.directives?.length) {
			const type = node.typeCondition?.name.value;
			if (!type || type === parentType) {
				return inlineSpreads(
					node.selectionSet.selections,
					parentType,
					fragments,
				);
			}
		}
		return [node];
	});
}

/**
 * The selections with the fields of the same response key merged into the
 * first one. Fields with directives stay apart, as in GraphiQL.
 */
function mergeFields(selections: readonly SelectionNode[]): SelectionNode[] {
	const merged: SelectionNode[] = [];
	const fields = new Map<string, { index: number; field: FieldNode }>();
	for (const selection of selections) {
		if (selection.kind !== Kind.FIELD || selection.directives?.length) {
			merged.push(selection);
			continue;
		}
		const key = (selection.alias ?? selection.name).value;
		const first = fields.get(key);
		if (!first) {
			fields.set(key, { index: merged.length, field: selection });
			merged.push(selection);
			continue;
		}
		if (first.field.selectionSet && selection.selectionSet) {
			const field: FieldNode = {
				...first.field,
				selectionSet: {
					...first.field.selectionSet,
					selections: [
						...first.field.selectionSet.selections,
						...selection.selectionSet.selections,
					],
				},
			};
			fields.set(key, { index: first.index, field });
			merged[first.index] = field;
		}
	}
	return merged;
}

/**
 * The query with its named fragments inlined, as GraphiQL's "Merge fragments
 * into query" does: the fragment definitions go, a spread becomes the
 * fragment's fields where the fragment is on the type it is spread in, else an
 * inline fragment, and fields asked twice merge. Without the schema the types
 * are unknown, so spreads become inline fragments.
 *
 * Null when the query has no fragments. Throws when it doesn't parse, has
 * comments (the printer drops them), or spreads an unknown or cyclic fragment.
 */
export function mergeFragments(
	query: string,
	schema?: GraphQLSchema,
): string | null {
	const document = parseWithoutComments(query, "Merging fragments");
	const fragments = new Map<string, FragmentDefinitionNode>();
	for (const definition of document.definitions) {
		if (definition.kind === Kind.FRAGMENT_DEFINITION) {
			fragments.set(definition.name.value, definition);
		}
	}
	if (fragments.size === 0) return null;
	checkSpreads(document, fragments);

	const typeInfo = schema ? new TypeInfo(schema) : undefined;
	const inline = {
		SelectionSet: (node: SelectionSetNode): SelectionSetNode => ({
			...node,
			selections: inlineSpreads(
				node.selections,
				typeInfo?.getParentType()?.name,
				fragments,
			),
		}),
		FragmentDefinition: () => null,
	};
	const inlined = visit(
		document,
		typeInfo ? visitWithTypeInfo(typeInfo, inline) : inline,
	);
	const merged = visit(inlined, {
		SelectionSet: (node): SelectionSetNode => ({
			...node,
			selections: mergeFields(node.selections),
		}),
	});
	return print(merged);
}
