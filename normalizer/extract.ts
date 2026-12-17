"use strict";

// THE PURE NORMALIZER (§5.4): no module state, no Project of its own.
//
// One function, called by the worker's batch pass: `normalize(sourceFile, checker)`
// → `NormalizedEntityOutput[]`. The SourceFile and its TypeChecker come from the
// worker's ts-morph Project; everything here walks the AST of the GIVEN file and
// answers the §5.3 columns plus the product's own form. The nodes are ts-morph
// nodes of a Project the worker owns and forgets after the batch.
//
// An entity is an object literal (top-level, nested inside a function, or
// exported via an export list), a class (declaration or expression), an
// interface, a type alias or an enum. Each carries its properties and methods
// with canonical type strings (see ./types.js) so downstream matchers can
// compare shapes. The normalizer is framework-agnostic: frameworks (mobx,
// zustand, zod, ...) run afterwards over the same SourceFile and re-normalize
// the entities they recognize.

import { SyntaxKind } from "ts-morph";
import type { Node, SourceFile, TypeChecker } from "ts-morph";
import { createHash } from "node:crypto";
import type { NormalizedEntityOutput, EntityMeta } from "@md-code/eslint-plugin/rule/types";

import { normalizeEntities } from "@md-code/entities-uniqueness/frameworks/entrypoint";
import type { EntityLike } from "@md-code/entities-uniqueness/matcher/types";

import { extractEnum } from "./enums";
import { unionValues } from "./values";
import { buildTree } from "./value-tree";
import type { ValueTreeLimits } from "./value-tree";
import { canonicalType, sanitizeTypeText } from "./types";
import type { NormalizedEntity, NormalizedFileData } from "./types";

// The canonical spelling of a RESOLVED object/array type: ts-morph prints
// `{ a: string; b: number; }` with spaces and a trailing semicolon, while the
// type-node canonicalizer emits `{a:string;b:number}`. Compact the resolved text
// to the same form so an inferred shape and an annotated shape compare equal.
const compactShape = (text: unknown): string =>
	String(text ?? "")
		.replace(/\s+/g, "")
		.replace(/;}/g, "}")
		.replace(/\bArray<([^>]*)>/g, "$1[]")
		.replace(/\bReadonlyArray<([^>]*)>/g, "$1[]");

// Placeholder type strings for values whose concrete type cannot be inferred.
const GENERIC_TYPES = new Set(["object", "array"]);

/** One property of an object literal, as the normalizer writes it. */
type MemberOut = { name: string; type: string; line?: number };
/** One method of a class/interface, as the normalizer writes it. */
type MethodOut = { name: string; params: readonly string[]; paramTypes: readonly string[]; returnType: string; line: number };
/** The identity of the declaration a type node names, as an opaque token. */
type Identity = { readonly id: string };

// The opaque token a declaration identity is stored as: a hash of the declaring
// file and the declaration's start offset. Same file + same position → same
// token, so two references to ONE declaration collapse; the path itself never
// enters the stored form. `pos` alone collides across files, `file` alone ignores
// position, so the pair hashed is the smallest thing that still names one node.
const idTokenOf = (file: string, pos: number): string => createHash("sha1").update(`${file} ${pos}`).digest("hex").slice(0, 24);
/** One declared property of an extracted class/interface/type. */
interface NormalizeProperty {
	readonly name: string;
	readonly type: string;
	readonly typeIdentity?: Identity | null;
	readonly line?: number;
	readonly private?: boolean;
	readonly static?: boolean;
	readonly readonly?: boolean;
}

const call = (node: unknown, method: string, ...args: readonly unknown[]): unknown => {
	const target = node as Record<string, unknown>;
	const fn = target[method];
	return typeof fn === "function" ? (fn as (...a: readonly unknown[]) => unknown).apply(target, args) : undefined;
};

const nodeKind = (node: unknown): number | undefined => {
	const k = call(node, "getKind");
	return typeof k === "number" ? k : undefined;
};

// Resolve the line from a node's start position against its source file.
const lineOf = (node: unknown, sourceFile: SourceFile, atEnd = false): number => {
	const pos = call(node, atEnd ? "getEnd" : "getStart");
	if (typeof pos !== "number") return 1;
	const lc = sourceFile.getLineAndColumnAtPos(pos);
	return lc && typeof lc.line === "number" ? lc.line : 1;
};

const isClassLikeNode = (node: unknown): boolean => {
	const k = nodeKind(node);
	return k === SyntaxKind.ClassDeclaration || k === SyntaxKind.ClassExpression;
};

const resolveType = (node: unknown): unknown => {
	try {
		return call(node, "getType");
	} catch {
		return null;
	}
};

// Whether a resolved type is one of the literal kinds, read dynamically so the
// `Type` generic of a given ts-morph build does not have to name each predicate.
const isLiteral = (type: unknown, predicate: string): boolean => call(type, predicate) === true;

// ── Declaration identity ─────────────────────────────────────────────────────
//
// Two entities that resolve to the SAME declaration are two references to one
// type — usage, not duplication. The symbol walk below follows import aliases
// and re-exports (getSymbol -> getAliasedSymbol) down to the FIRST declaration,
// and keeps its file + start offset — stable under any local name.
const aliasedSymbol = (symbol: unknown): unknown => {
	if (symbol === null || symbol === undefined) return null;
	const isAlias = call(symbol, "isAlias");
	if (typeof isAlias !== "boolean" || !isAlias) return symbol;
	const aliased = call(symbol, "getAliasedSymbol");
	return aliased === null || aliased === undefined ? null : aliased;
};

const declarationIdentity = (symbol: unknown): Identity | null => {
	const target = aliasedSymbol(symbol);
	if (target === null || target === undefined) return null;
	const declarations = call(target, "getDeclarations");
	if (!Array.isArray(declarations) || declarations.length === 0) return null;
	const decl = declarations[0];
	const sourceFile = call(decl, "getSourceFile");
	const filePath = call(sourceFile, "getFilePath");
	const pos = call(decl, "getStart");
	if (typeof filePath !== "string" || typeof pos !== "number") return null;

	return { id: idTokenOf(filePath, pos) };
};

// The declaration a type node points at (`Shared`, `Shared<T>`, `ns.Shared`).
const identityOfTypeNode = (typeNode: unknown): Identity | null => {
	if (typeNode === null || typeNode === undefined) return null;
	const type = call(typeNode, "getType");
	const fromType = type === null || type === undefined ? null : call(type, "getSymbol");
	const direct = fromType ?? call(typeNode, "getSymbol");
	return declarationIdentity(direct);
};

// The declaration a property's TYPE names, unless that declaration IS the
// entity: a property typed with another entity's declaration is a USE of it,
// not a copy. The comparison is against the entity's OWN identity token, so
// neither side needs the declaring path to be known.
const propertyTypeIdentity = (typeNode: unknown, entityNode: unknown, sourceFile: SourceFile): Identity | null => {
	const identity = identityOfTypeNode(typeNode);
	if (!identity) return null;
	const own = call(entityNode, "getStart");
	if (typeof own !== "number") return identity;

	return identity.id === idTokenOf(sourceFile.getFilePath(), own) ? null : identity;
};

// Canonical type string for the value a node expression holds.
const inferType = (node: unknown): string => {
	try {
		const k = nodeKind(node);

		// `expr as T` — the assertion carries the intended type.
		if (k === SyntaxKind.AsExpression || k === SyntaxKind.TypeAssertionExpression) {
			const typeNode = call(node, "getTypeNode");
			if (typeNode) return canonicalType(typeNode) || "object";
			const resolved = resolveType(node);
			if (resolved) return sanitizeTypeText(call(resolved, "getText")) || "object";
			return "object";
		}

		if (k === SyntaxKind.ArrowFunction || k === SyntaxKind.FunctionExpression) return "function";
		if (k === SyntaxKind.TemplateExpression || k === SyntaxKind.NoSubstitutionTemplateLiteral) return "string";

		const resolved = resolveType(node);
		if (resolved) {
			// Literal-typed initializers (`false`, `3`, `"x"`) resolve to their
			// literal type — map them to the primitive so shapes compare.
			if (isLiteral(resolved, "isBooleanLiteral")) return "boolean";
			if (isLiteral(resolved, "isNumberLiteral")) return "number";
			if (isLiteral(resolved, "isStringLiteral")) return "string";
			if (isLiteral(resolved, "isTemplateLiteral")) return "string";
			// An object/array literal resolves to its WIDENED shape
			// (`{a: string}`, `string[]`) — the same form a hand-written type
			// annotation produces. Compact it to the canonical spelling so an
			// unannotated default object compares equal to the interface it mirrors.
			if (k === SyntaxKind.ObjectLiteralExpression || k === SyntaxKind.ArrayLiteralExpression) {
				const shape = compactShape(sanitizeTypeText(call(resolved, "getText")));
				if (shape && shape !== "any" && shape !== "unknown") return shape;
				return k === SyntaxKind.ArrayLiteralExpression ? "array" : "object";
			}
			const text_ = sanitizeTypeText(call(resolved, "getText"));
			if (text_ && text_ !== "any" && text_ !== "unknown") return text_;
		}
		return k === SyntaxKind.ArrayLiteralExpression ? "array" : "object";
	} catch {
		return "object";
	}
};

// `x satisfies Foo`, `x as const`, `<Foo>x` — the assertion WRAPS the value, and
// the entity is the value. `isConst` marks `as const`, whose shape is the literal.
const ASSERTION_KINDS = new Map<number, string>([
	[SyntaxKind.AsExpression, "as"],
	[SyntaxKind.SatisfiesExpression, "satisfies"],
	[SyntaxKind.TypeAssertionExpression, "asserts"],
]);

type AssertionOut = { node: unknown; form: string | null; type: unknown; isConst: boolean };

const assertionOf = (initializer: unknown): AssertionOut => {
	let node = initializer;
	while (node !== undefined && nodeKind(node) === SyntaxKind.ParenthesizedExpression) node = call(node, "getExpression");
	const form = ASSERTION_KINDS.get(nodeKind(node) ?? -1);
	if (!form) return { node: initializer, form: null, type: null, isConst: false };
	const typeNode = call(node, "getTypeNode");
	const type = typeNode === null || typeNode === undefined ? null : call(typeNode, "getText");

	return { node: call(node, "getExpression") ?? initializer, form, type, isConst: type === "const" };
};

// Properties of an object-literal node: [{ name, type }].
// Factory members (`key: () => ({...})`) contribute the properties of the
// returned object instead of a bare "function" type.
const objectLiteralMembers = (objectLiteralNode: unknown, sourceFile?: SourceFile): MemberOut[] => {
	const members: MemberOut[] = [];
	// The declaration line of a member, when the source file is known. The view
	// anchors a highlight here instead of on an earlier mention of the name.
	const memberLine = (member: unknown): { line?: number } => (sourceFile ? { line: lineOf(member, sourceFile) } : {});
	const properties = call(objectLiteralNode, "getProperties");
	for (const member of Array.isArray(properties) ? properties : []) {
		const name = call(member, "getName");
		if (typeof name !== "string") continue;

		if (call(member, "isMethodDeclaration") === true) {
			members.push({ name, type: "function", ...memberLine(member) });
			continue;
		}

		if (call(member, "isShorthandPropertyAssignment") === true || call(member, "isSpreadAssignment") === true) {
			members.push({ name, type: "object", ...memberLine(member) });
			continue;
		}

		const initializer = call(member, "getInitializer");
		if (initializer === null || initializer === undefined) {
			const typeNode = call(member, "getTypeNode");
			const t = typeNode === null || typeNode === undefined ? "object" : canonicalType(typeNode) || "object";
			// `Record<number, X>` maps are keyed by numeric id — the keys are
			// data, not shape. Only string-keyed records count as properties.
			if (/^Record<\s*number\b/.test(t)) continue;
			members.push({ name, type: t, ...memberLine(member) });
			continue;
		}

		const k = nodeKind(initializer);
		if (k === SyntaxKind.ArrowFunction || k === SyntaxKind.FunctionExpression) {
			let body = call(initializer, "getBody");
			// `() => ({ ... })` — the object literal is wrapped in parens.
			if (body !== null && body !== undefined && nodeKind(body) === SyntaxKind.ParenthesizedExpression) body = call(body, "getExpression");
			const bodyKind = body === null || body === undefined ? undefined : nodeKind(body);
			if (body !== null && body !== undefined && bodyKind === SyntaxKind.ObjectLiteralExpression) {
				for (const inner of objectLiteralMembers(body, sourceFile)) members.push(inner);
				continue;
			}
			const statements = call(initializer, "getStatements");
			const list = Array.isArray(statements) ? statements : [];
			const last = list.length === 0 ? null : list[list.length - 1];
			const ret = last === null ? null : call(last, "getExpression");
			if (ret !== null && ret !== undefined && nodeKind(ret) === SyntaxKind.ObjectLiteralExpression) {
				for (const inner of objectLiteralMembers(ret, sourceFile)) members.push(inner);
				continue;
			}
			members.push({ name, type: "function", ...memberLine(member) });
			continue;
		}

		const t = inferType(initializer);
		if (/^Record<\s*number\b/.test(t)) continue;
		members.push({ name, type: t, ...memberLine(member) });
	}

	return members;
};

/** The shape `extractClassLike` / `extractTypeAlias` / `extractObject` answer. */
type ExtractedShape = EntityLike;
/** A class/interface extraction request. */
type ClassLikeRequest = { name: string; sourceFile: SourceFile; isInterface: boolean };

// Class / interface (declaration or expression) -> entity.
const extractClassLike = (node: unknown, request: ClassLikeRequest): ExtractedShape => {
	const { name, sourceFile, isInterface } = request;
	const properties: NormalizeProperty[] = [];
	const methods: MethodOut[] = [];

	// `interface Box<T> { value: T }` and `interface Box<U> { value: U }` are the
	// same shape. A declared type parameter is a HOLE, not a name, so every type
	// mentioning one is canonicalized to the same placeholder.
	const typeParams = call(node, "getTypeParameters");
	const holes = (Array.isArray(typeParams) ? typeParams : []).map((p) => call(p, "getName")).filter((n): n is string => typeof n === "string");
	const canon = (typeNode: unknown, fallback: string): string => {
		const text = (typeNode === null || typeNode === undefined ? null : canonicalType(typeNode)) || fallback;
		if (!holes.length || !text) return text;

		return text.replace(new RegExp(`\\b(?:${holes.join("|")})\\b`, "g"), "§");
	};

	const members = call(node, "getMembers");
	for (const member of Array.isArray(members) ? members : []) {
		const mk = nodeKind(member);
		if (mk === SyntaxKind.PropertyDeclaration || mk === SyntaxKind.PropertySignature) {
			const pName = call(member, "getName");
			if (typeof pName !== "string") continue;
			const typeNode = call(member, "getTypeNode");
			const initializer = call(member, "getInitializer");
			let type =
				typeNode === null || typeNode === undefined
					? initializer === null || initializer === undefined
						? "object"
						: inferType(initializer)
					: canon(typeNode, "object");
			// `receiptUrl?: string` — the question token is an OPTIONAL member,
			// the same shape as `string | undefined` / zod's `.optional()`. Fold
			// it into the canonical type so both spellings compare equal.
			if (call(member, "hasQuestionToken") === true && !type.endsWith("?")) type = `${type}?`;
			const modifiers = call(member, "getModifiers");
			const words = (Array.isArray(modifiers) ? modifiers : []).map((x) => call(x, "getText"));
			const identity = propertyTypeIdentity(typeNode, node, sourceFile);
			properties.push({
				name: pName,
				type,
				// The declaration the type names, when it is another entity's: two
				// properties typed with ONE imported declaration only use it.
				...(identity ? { typeIdentity: identity } : {}),
				// The declaration line: the view anchors the highlight here, not on
				// an earlier mention of the name in a doc comment above it.
				line: lineOf(member, sourceFile),
				// `#value` is private to the class; `static`/`readonly` say what it is.
				...(pName.startsWith("#") ? { private: true } : {}),
				...(words.includes("static") ? { static: true } : {}),
				...(words.includes("readonly") ? { readonly: true } : {}),
			});
			continue;
		}
		if (mk === SyntaxKind.MethodDeclaration || mk === SyntaxKind.MethodSignature) {
			const mName = call(member, "getName");
			if (typeof mName !== "string") continue;
			const paramNodes = call(member, "getParameters");
			const params = (Array.isArray(paramNodes) ? paramNodes : []).map((p) => String(call(p, "getName") ?? ""));
			// Parameter TYPES are the signature; names are local labels. Capture
			// both so `f(id: string)` ≡ `f(ticketId: string)` compares equal.
			const paramTypes = (Array.isArray(paramNodes) ? paramNodes : []).map((p) => {
				const tn = call(p, "getTypeNode");
				return tn === null || tn === undefined ? "object" : canon(tn, "object");
			});
			const typeNode = call(member, "getReturnType");
			methods.push({
				name: mName,
				params,
				paramTypes,
				returnType: typeNode === null || typeNode === undefined ? "void" : canon(typeNode, "void"),
				line: lineOf(member, sourceFile),
			});
			continue;
		}
		// A getter (`get darkMode(): boolean`) is a READ-ONLY PROPERTY to a reader
		// of the class: it exposes a value under a name, exactly like a readonly
		// field. Extracting it as a property lets a getter-based view be compared
		// with an interface / state object that declares the same fields.
		if (mk === SyntaxKind.GetAccessor) {
			const gName = call(member, "getName");
			if (typeof gName !== "string") continue;
			const typeNode = call(member, "getReturnType");
			const identity = propertyTypeIdentity(typeNode, node, sourceFile);
			properties.push({
				name: gName,
				type: typeNode === null || typeNode === undefined ? "object" : canon(typeNode, "object"),
				...(identity ? { typeIdentity: identity } : {}),
				line: lineOf(member, sourceFile),
				readonly: true,
			});
			continue;
		}
		// Constructor parameter properties (`constructor(private x: string)`)
		// are Parameters carrying visibility/readonly modifiers — they are
		// properties of the class, not method args.
		if (mk === SyntaxKind.Constructor) {
			const params = call(member, "getParameters");
			for (const prm of Array.isArray(params) ? params : []) {
				const mods = call(prm, "getModifiers");
				const isParamProperty = (Array.isArray(mods) ? mods : []).some((m) => {
					const t = call(m, "getText");
					return t === "private" || t === "protected" || t === "public" || t === "readonly";
				});
				if (!isParamProperty) continue;
				const pName = call(prm, "getName");
				if (typeof pName !== "string") continue;
				const typeNode = call(prm, "getTypeNode");
				const identity = propertyTypeIdentity(typeNode, node, sourceFile);
				properties.push({
					name: pName,
					type: typeNode === null || typeNode === undefined ? "object" : canonicalType(typeNode) || "object",
					...(identity ? { typeIdentity: identity } : {}),
				});
			}
		}
	}

	const heritage = call(node, "getHeritageClauses");
	const extendsList: string[] = [];
	const implementsList: string[] = [];
	let heritageIdentity: Identity | null = null;
	for (const clause of Array.isArray(heritage) ? heritage : []) {
		const token = call(clause, "getToken");
		const isExtends = token === SyntaxKind.ExtendsKeyword;
		const typeNodes = call(clause, "getTypeNodes");
		for (const expr of Array.isArray(typeNodes) ? typeNodes : []) {
			const t =
				expr === null || expr === undefined
					? ""
					: canonicalType(expr) || String(call(expr, "getText") ?? "");
			if (isExtends) {
				extendsList.push(t);
				if (!heritageIdentity) heritageIdentity = identityOfTypeNode(expr);
			} else implementsList.push(t);
		}
	}

	const line = lineOf(node, sourceFile);
	const endLine = lineOf(node, sourceFile, true);

	return {
		name,
		kind: isInterface ? "interface" : "class",
		line,
		endLine,
		properties,
		methods,
		extends: extendsList.length === 1 ? extendsList[0] : extendsList.length > 1 ? extendsList : null,
		implements: implementsList,
		imports: [],
		framework: null,
		// A class/interface with NO members of its own is its single base type: it
		// adds nothing, so two such declarations of the same base are two usages of
		// that base. One with own members is a shape of its own and gets no identity.
		resolvedDeclaration: properties.length === 0 && methods.length === 0 && extendsList.length === 1 ? heritageIdentity : null,
	};
};

// Type alias -> entity.
//   type X = { ... }         -> kind "type", properties from the literal
//   type X = Y               -> kind "type", aliasOf "Y" (no own shape)
//   type X = SomeType<...>   -> kind "type", typeText = canonical text
// Aliases whose target contains a `typeof` (TypeQuery) are framework instance
// types (e.g. `Instance<typeof Model>`) — the generated type of a store, not a
// hand-written shape — so they are not extracted.
const extractTypeAlias = (node: unknown, request: { name: string; sourceFile: SourceFile }): ExtractedShape | null => {
	const { name, sourceFile } = request;
	const typeNode = call(node, "getTypeNode");
	if (typeNode === null || typeNode === undefined) return null;

	// `typeof` anywhere in the alias target marks a framework instance type
	// (e.g. `Instance<typeof Model>`) — the generated type of a store, not a
	// hand-written shape.
	let hasTypeQuery = false;
	(typeNode as Node).forEachDescendant((d) => {
		if (nodeKind(d) === SyntaxKind.TypeQuery) hasTypeQuery = true;
	});
	if (hasTypeQuery) return null;

	const k = nodeKind(typeNode);
	const properties: NormalizeProperty[] = [];
	const methods: MethodOut[] = [];
	let aliasOf: string | null = null;
	let typeText: string | null = null;

	if (k === SyntaxKind.TypeLiteral) {
		const members = call(typeNode, "getMembers");
		for (const member of Array.isArray(members) ? members : []) {
			const mk = nodeKind(member);
			if (mk === SyntaxKind.PropertySignature) {
				const pName = call(member, "getName");
				if (typeof pName !== "string") continue;
				const tNode = call(member, "getTypeNode");
				let t = tNode === null || tNode === undefined ? "object" : canonicalType(tNode) || "object";
				// `x?: T` in a type literal is optional, the same as `T | undefined`.
				if (call(member, "hasQuestionToken") === true && !t.endsWith("?")) t = `${t}?`;
				// `Record<number, X>` maps are keyed by numeric id — the keys
				// are data, not shape (mirrors objectLiteralMembers).
				if (/^Record<\s*number\b/.test(t)) continue;
				const identity = propertyTypeIdentity(tNode, node, sourceFile);
				properties.push({ name: pName, type: t, ...(identity ? { typeIdentity: identity } : {}), line: lineOf(member, sourceFile) });
			} else if (mk === SyntaxKind.MethodSignature) {
				const mName = call(member, "getName");
				if (typeof mName !== "string") continue;
				const paramNodes = call(member, "getParameters");
				const params = (Array.isArray(paramNodes) ? paramNodes : []).map((p) => String(call(p, "getName") ?? ""));
				const paramTypes = (Array.isArray(paramNodes) ? paramNodes : []).map((p) => {
					const tn = call(p, "getTypeNode");
					return tn === null || tn === undefined ? "object" : canonicalType(tn) || "object";
				});
				const rtNode = call(member, "getReturnType");
				methods.push({
					name: mName,
					params,
					paramTypes,
					returnType: rtNode === null || rtNode === undefined ? "void" : canonicalType(rtNode) || "void",
					line: lineOf(member, sourceFile),
				});
			}
		}
	} else if (k === SyntaxKind.TypeReference) {
		const typeArgs = call(typeNode, "getTypeArguments");
		if ((Array.isArray(typeArgs) ? typeArgs : []).length === 0) {
			aliasOf = call(typeNode, "getText") != null ? String(call(typeNode, "getText")) : null;
		} else {
			typeText = canonicalType(typeNode) || (call(typeNode, "getText") != null ? String(call(typeNode, "getText")) : null);
		}
	} else {
		typeText = canonicalType(typeNode) || (call(typeNode, "getText") != null ? String(call(typeNode, "getText")) : null);
	}

	const line = lineOf(node, sourceFile);
	const endLine = lineOf(node, sourceFile, true);

	return {
		name,
		kind: "type",
		line,
		endLine,
		properties,
		methods,
		extends: null,
		implements: [],
		imports: [],
		framework: null,
		aliasOf,
		typeText,
		// `type X = Y` is Y itself under another name. Its IDENTITY is Y's
		// declaration, resolved through aliases and re-exports.
		resolvedDeclaration: aliasOf ? identityOfTypeNode(typeNode) : null,
		// `type X = "a" | "b"` is a closed set of values — the same set an enum of
		// those values stands for.
		values: unionValues(typeNode),
	};
};

const extractObject = (name: string, objectNode: unknown, request: { sourceFile: SourceFile; imports: ReadonlySet<string>; limits: ValueTreeLimits }): ExtractedShape => {
	const { sourceFile, imports } = request;
	const properties = objectLiteralMembers(objectNode, sourceFile);
	const line = lineOf(objectNode, sourceFile);
	const endLine = lineOf(objectNode, sourceFile, true);

	return {
		name,
		kind: "object",
		line,
		endLine,
		properties,
		methods: [],
		extends: null,
		implements: [],
		imports: [...imports],
		framework: null,
		// The VALUES the literal stands for: a renamed copy of the same tree is a
		// duplicate even when the names differ (see matcher/values.js). Bounded by the
		// product's own limits — the closure's, never a literal here.
		valueTree: buildTree(objectNode, 0, null, 0, request.limits),
	};
};

// ── THE EXTRACTION PASS OVER ONE SourceFile ─────────────────────────────────

/** The entities one file declares, before frameworks re-normalize them. */
const extractEntities = (sourceFile: SourceFile, limits: ValueTreeLimits): EntityLike[] => {
	const entities: EntityLike[] = [];
	if (/\.e2e\.[cm]?[jt]sx?$/.test(sourceFile.getFilePath())) return entities;

	const imports = new Set<string>();
	for (const decl of sourceFile.getImportDeclarations()) {
		for (const spec of decl.getNamedImports()) imports.add(spec.getName());
	}

	const seen = new Set<string>();
	const push = (entity: EntityLike): void => {
		const key = String(entity.name ?? "");
		if (seen.has(key)) return;
		seen.add(key);
		entities.push(entity);
	};

	sourceFile.forEachDescendant((node) => {
		const k = nodeKind(node);
		if (k === SyntaxKind.VariableStatement) {
			const declarations = call(node, "getDeclarations") ?? [];
			for (const decl of Array.isArray(declarations) ? declarations : []) {
				const name = call(decl, "getName");
				const declaredInit = call(decl, "getInitializer");
				if (typeof name !== "string" || !declaredInit) continue;
				// `x satisfies Foo` / `x as const` — the ASSERTION is not the value: the
				// entity is what stands under it, and the assertion is recorded beside it.
				const assertion = assertionOf(declaredInit);
				const initializer = assertion.node;
				const ik = nodeKind(initializer);
				if (ik === SyntaxKind.ObjectLiteralExpression) {
					const typeNode = call(decl, "getTypeNode");
					// `const x: Foo = { ... }` — a literal annotated with a named type
					// implements that type: the interface/type is the entity, the literal
					// is an instance, not a new one. Only a bare TypeReference counts.
					const isNamedType =
						typeNode !== null && typeNode !== undefined &&
						nodeKind(typeNode) === SyntaxKind.TypeReference &&
						((call(typeNode, "getTypeArguments") ?? []) as readonly unknown[]).length === 0;
					// `const x: Foo = …` and `const x = … satisfies Foo` are one statement:
					// the shape is named, and the literal is an instance of it.
					const namesShape = assertion.form === "satisfies" && assertion.type;
					if (isNamedType || namesShape) continue;
					push(extractObject(name, initializer, { sourceFile, imports, limits }));
				} else if (isClassLikeNode(initializer)) {
					const rawExprName = call(initializer, "getName");
					const exprName = typeof rawExprName === "string" ? rawExprName : name;
					push(extractClassLike(initializer, { name: exprName, sourceFile, isInterface: false }));
				}
			}
			return;
		}
		if (k === SyntaxKind.ClassDeclaration) {
			const className = call(node, "getName");
			push(extractClassLike(node, { name: typeof className === "string" ? className : "anonymous", sourceFile, isInterface: false }));
			return;
		}
		if (k === SyntaxKind.InterfaceDeclaration) {
			const interfaceName = call(node, "getName");
			push(extractClassLike(node, { name: typeof interfaceName === "string" ? interfaceName : "anonymous", sourceFile, isInterface: true }));
			return;
		}
		if (k === SyntaxKind.TypeAliasDeclaration) {
			const name = call(node, "getName");
			if (typeof name !== "string") return;
			const entity = extractTypeAlias(node, { name, sourceFile });
			if (entity) push(entity);
			return;
		}
		// An enum is a shape like any other: a closed set of names and values.
		if (k === SyntaxKind.EnumDeclaration) {
			const name = call(node, "getName");
			if (typeof name !== "string") return;
			push(extractEnum(node, { name }));
		}
	});

	return entities;
};

// ── THE §5.3 ROW and the PURE PASS ───────────────────────────────────────────

/** The §5.3 `kind` number for a normalized entity kind name. */
const KIND_NUMBERS = new Map<string, number>([
	["object", 1],
	["class", 2],
	["interface", 3],
	["type", 4],
	["enum", 5],
]);

/** The §5.3 row one normalized entity fills: the entity_id is its position in the file. */
const metaOf = (entity: EntityLike & { readonly name: string; readonly kind: string; readonly line: number; readonly endLine: number; readonly properties: readonly unknown[]; readonly methods: readonly unknown[] }, position: number): EntityMeta => ({
	entity_id: position,
	file_id: 0,
	parent_entity_id: null,
	rule_mask: 0,
	kind: KIND_NUMBERS.get(entity.kind) ?? 0,
	name: entity.name,
	line_start: entity.line,
	line_end: entity.endLine,
	member_count: entity.properties.length + entity.methods.length,
	symbol_uid: null,
});

/**
 * One entity as the normalizer leaves it: its identity, its shape, and the
 * positions its declaration occupies.
 *
 * THE FORM IS WHAT, NEVER WHERE. No machine path enters the stored form: no
 * `id`, `sourceFile` nor `path` is written here — the worker's `entityOf`
 * refills them from the row's root-relative path when the report reads it.
 */
const toNormalizedEntity = (entity: EntityLike): EntityLike & { readonly name: string; readonly kind: string; readonly line: number; readonly endLine: number; readonly properties: NonNullable<EntityLike["properties"]>; readonly methods: NonNullable<EntityLike["methods"]> } => {
	const name = String(entity.name ?? "");
	const line = Number.isFinite(Number(entity.line)) ? Number(entity.line) : 1;
	const endLine = Math.max(line, Number.isFinite(Number(entity.endLine)) ? Number(entity.endLine) : line);

	return {
		...entity,
		name,
		kind: String(entity.kind ?? "object"),
		line,
		endLine,
		properties: entity.properties ?? [],
		methods: entity.methods ?? [],
	};
};

/**
 * THE PURE PASS (§5.4): one SourceFile, its TypeChecker, and the entities it
 * declares. Frameworks re-normalize the recognized entities over the SAME
 * SourceFile; every entity becomes the §5.3 row plus its own form. Nothing here
 * depends on anything but the source code and its imported types.
 */
const normalizeWith = (limits: ValueTreeLimits): NormalizePass => (sourceFile: SourceFile, _checker: TypeChecker): NormalizedEntityOutput[] => {
	const entities = normalizeEntities(extractEntities(sourceFile, limits), {
		sourceFile,
		text: sourceFile.getFullText(),
		imports: new Set(),
		valueTree: limits,
	}) as readonly EntityLike[];
	const outputs: NormalizedEntityOutput[] = [];
	for (const entity of entities) {
		const form = toNormalizedEntity(entity);
		outputs.push({ entity: metaOf(form, outputs.length), form });
	}

	return outputs;
};

/** The two-parameter §5.4 pass the rule's descriptor carries: the same pure pass, built from the product's own limits. */
type NormalizePass = (sourceFile: SourceFile, checker: TypeChecker) => NormalizedEntityOutput[];

export { GENERIC_TYPES, extractClassLike, extractObject, extractTypeAlias, inferType, normalizeWith, objectLiteralMembers, sanitizeTypeText };
export type { NormalizedEntity, NormalizedFileData, NormalizePass };