"use strict";

// Combines the signals into a single confidence (0..1) and a tier.
//
// Default weights:
//   confidence = 0.25*properties + 0.30*methods + 0.20*signature
//              + 0.15*name + 0.10*inheritance
// `name` is not a verdict of its own — it is the always-on part of the SIGNATURE
// verdict (a name is part of a signature); the report shows it inside Signature.
// `values` (deep value comparison) carries weight 0 by default: when it has
// evidence it DECIDES the pair on its own (values are the strongest identity
// fact), and the structural signals stand down.
//
// Tiers:
//   duplicate : confidence >= duplicate threshold (default 0.85)
//   extract   : confidence >= extract threshold   (default 0.50)
//   similar   : confidence >= similar threshold   (default 0.35)
//   alias     : one entity is an alias of the other — reuse, NOT duplication
//   (none)    : below similar — not reported as a candidate
//
// `reason` always lists every signal's contribution so a score is explainable.

import { GEOMETRY_SIGNALS, IDENTITY_SIGNALS, KIND, SIGNAL, TIER } from "./constants";
import { DEFAULTS } from "@md-code/entities-uniqueness/config/defaults";
import { sameSymbol } from "@md-code/entities-uniqueness/filter/same-symbol";
import { combine, matchSignals } from "./matcher/index";
import { memberNames, shapeScore, typeFacts, typesAgree } from "./matcher/methods";

const DEFAULT_WEIGHTS = DEFAULTS.weights;
const DEFAULT_THRESHOLDS = DEFAULTS.thresholds;

// The identity signals (structure of the entity) share a fixed budget of
// `1 - name_weight` and are re-normalized over whichever of them carry evidence
// for a given pair. `name` is a separate, always-on bonus (names always exist)
// that is never re-normalized upward, so a weak name match cannot dominate a pair
// whose real signal is its structure. Both lists live in constants.ts.
const IDENTITY_KEYS = IDENTITY_SIGNALS;
// When values carry evidence they are the whole structural verdict: a renamed
// copy is judged by its values, not diluted by name-only shape overlap.
const NAME_KEY = SIGNAL.Name;

const round = (n) => Math.round(n * 1000) / 1000;

// Per-key fallback so a partial override keeps the rest of the defaults.
const resolveWeights = (override) => {
	const o = override || {};

	return {
		properties: o.properties ?? DEFAULT_WEIGHTS.properties,
		methods: o.methods ?? DEFAULT_WEIGHTS.methods,
		signature: o.signature ?? DEFAULT_WEIGHTS.signature,
		values: o.values ?? DEFAULT_WEIGHTS.values,
		name: o.name ?? DEFAULT_WEIGHTS.name,
		inheritance: o.inheritance ?? DEFAULT_WEIGHTS.inheritance,
	};
};

const resolveThresholds = (override) => {
	const o = override || {};

	return {
		error: o.error ?? DEFAULT_THRESHOLDS.error,
		warn: o.warn ?? DEFAULT_THRESHOLDS.warn,
	};
};

// An identity signal only counts toward confidence when it carries discriminating
// evidence for the pair. A signal that is empty on both sides (no methods, no
// shared methods, no heritage) is *neutral* — it neither supports nor refutes
// similarity, so its weight is redistributed across the identity signals that do
// have evidence. This is what stops two unrelated data-only types from scoring high
// just because they happen to both lack methods.
const hasEvidence = (s) => s && s.hasEvidence !== false;

// A type alias whose target is another entity in the project (`type X = Y`)
// carries no shape of its own — it IS the target. That is reuse (inheritance),
// not duplication: the pair gets the `alias` verdict, never `duplicate`.
const aliasPair = (a, b) => {
	if (a.aliasOf && a.aliasOf === b.name) return { alias: a, target: b };
	if (b.aliasOf && b.aliasOf === a.name) return { alias: b, target: a };

	return null;
};

// A hand-written type object whose shape duplicates a framework store model's
// shape (e.g. `type DocumentData = {...}` vs `t.model("DocumentStore", {...})`).
// The weighted score under-counts this because the store model has no methods
// while the type copy may declare them, dragging the methods signal to 0. When
// the type's data shape is mostly the store's shape (high overlap + type
// agreement), the pair is a duplicate regardless of the methods mismatch.
const isStoreModelCopy = (a, b) => {
	const type = a.kind === "type" ? a : b.kind === "type" ? b : null;
	const store = a.storeModel ? a : b.storeModel ? b : null;
	if (!type || !store) return null;
	// A tiny type sharing a couple of generic field names (id, name, ...) with a
	// store is not a copy of it — require a real shape to compare.
	if ((type.properties || []).length < 3) return null;
	const s = shapeScore(type, store, {});
	if (s.evidence.overlap >= 0.6 && s.evidence.typeAgreement >= 0.75) return s;

	return null;
};

// An object LITERAL and a TYPE that declare exactly the same fields are one
// thing spelled twice: `const ABC = { a: 1, b: 2 }` stands for
// `type BCA = { a: number; b: number }`. The names differ by construction, so
// only the fields can say it.
const isLiteralOfType = (a, b) => {
	const literal = a.kind === "object" && !a.storeModel ? a : b.kind === "object" && !b.storeModel ? b : null;
	const type = a.kind === "type" ? a : b.kind === "type" ? b : null;
	if (!literal || !type) return null;
	const s = shapeScore(literal, type, {});
	if (s.evidence.aCount < 2 || s.evidence.aCount !== s.evidence.bCount) return null;
	if (s.evidence.overlap < 1 || s.evidence.typeAgreement < 1) return null;

	return {
		confidence: 0.9,
		kind: KIND.Duplicate,
		reason: `literal shape: ${literal.name} declares exactly the fields of ${type.name}`,
	};
};

// Two entities of the same kind with the exact same data shape (every property
// name and type matches, at least a couple of properties) are duplicates — the
// weighted blend under-counts this when the names differ only slightly or one
// side carries extra non-data signals.
const isIdenticalShape = (a, b, signals) => {
	if (!signals || !signals.properties || !signals.properties.evidence) return null;
	if (a.kind !== b.kind) return null;
	const ev = signals.properties.evidence;
	// Two-field shapes ({id, name}, ...) are the most common shape in any
	// codebase and are not discriminating evidence — that stays the territory
	// of the weighted blend. Only a full, multi-field identical shape is a
	// fast-path duplicate.
	if (ev.aCount < 3 || ev.bCount < 3) return null;
	if (ev.overlap < 1 || ev.typeAgreement < 1) return null;
	// Identical shape under DIFFERENT names is an extraction opportunity
	// (shared-type suggestion), not a duplicate. A copy carries a copy-like
	// name (TokenQuery / TokenQueryCopy); two domain profiles that happen to
	// converge on the same fields do not.
	const nameScore = signals.name && signals.name.score;
	if (typeof nameScore !== "number" || nameScore < 0.6) return null;

	return {
		confidence: 0.92,
		kind: KIND.Duplicate,
		reason: `identical shape: ${a.name} and ${b.name} have the same properties and types`,
	};
};

// An `enum` and a literal union are the same closed set of values spelled two
// ways — `enum { Pending = "pending" }` and `type X = "pending"`. Names differ by
// construction, so no name-based signal can see it; the VALUES decide.
const sameValueSet = (a, b) => {
	const A = a.values ?? [];
	const B = b.values ?? [];
	if (!A.length || !B.length) return null;
	// Only a closed set counts: an enum, or a type made of literals.
	if (![a.kind, b.kind].includes("enum") && ![...A, ...B].length) return null;
	if (A.length !== B.length) return null;
	const setB = new Set(B);
	if (!A.every((v) => setB.has(v))) return null;

	return {
		confidence: 0.95,
		kind: KIND.Duplicate,
		reason: `same value set: ${a.name} and ${b.name} stand for the same ${A.length} value(s)`,
	};
};

// ── Geometry: what the pair IS ──────────────────────────────────────────────
// A KIND is a fact about the two member sets, never a confidence band:
//   duplicate — every member of A is in B AND every member of B is in A (equal
//               sets on at least one compared side),
//   partial   — one side's set is entirely contained in the other's while the
//               sizes differ (100% of the smaller shape is repeated).
// Confidence and the user's thresholds only decide HOW LOUD the finding is.
const setOf = (members) => new Set(members.map((member) => String(member ?? "")));

const containedIn = (big, small) => [...small].every((member) => big.has(member));

const memberSetsOf = (entity, ignored) => {
	const keep = (name) => !ignored.includes(String(name ?? ""));

	return {
		properties: setOf(
			(entity.properties ?? [])
				.filter((property) => keep(property.name))
				.map((property) => `${property.name}:${property.type ?? ""}`),
		),
		methods: setOf((entity.methods ?? []).filter((method) => keep(method.name)).map((method) => method.name)),
		values: setOf((entity.values ?? []).map((value) => JSON.stringify(value))),
		heritage: setOf([...(entity.extends ?? []), ...(entity.implements ?? [])].map((base) => base?.name ?? base)),
	};
};

/** The sides that are equal, the sides that are a strict subset, nothing else. */
const geometryOf = (a, b, ignored = []) => {
	const left = memberSetsOf(a, ignored);
	const right = memberSetsOf(b, ignored);
	const equal = [];
	const subsets = [];
	for (const key of GEOMETRY_SIGNALS) {
		const one = left[key];
		const other = right[key];
		if (one.size === 0 || other.size === 0) continue;
		if (one.size === other.size && containedIn(one, other)) {
			equal.push(key);
			continue;
		}
		if (containedIn(one, other) || containedIn(other, one)) subsets.push(key);
	}

	return { equal, subsets, duplicate: equal.length > 0 };
};

const decide = (a, b, input?) => {
	const { signals, weights: rawWeights, thresholds: rawThresholds } = input || {};
	const weights = resolveWeights(rawWeights);
	const thresholds = resolveThresholds(rawThresholds);
	const sig = (signals && signals.evidence) || signals || {};
	const zero = { properties: 0, methods: 0, signature: 0, values: 0, name: 0, inheritance: 0 };
	const geometry = geometryOf(a, b, input?.ignored ?? []);

	// Seriousness is the user's two thresholds and nothing else — a duplicate can
	// be a warning, a partial can be an error, and below the warn cut the pair is
	// not a finding at all.
	const tierOf = (confidence) =>
		confidence >= thresholds.error ? TIER.Error : confidence >= thresholds.warn ? TIER.Warn : null;

	const verdict = (facts, extra?) => ({
		isError: (facts.tier ?? tierOf(facts.confidence)) === TIER.Error,
		confidence: facts.confidence,
		kind: facts.kind,
		geometry,
		tier: facts.tier ?? tierOf(facts.confidence),
		reason: facts.reason,
		signals: sig,
		contributions: extra?.contributions ?? { ...zero },
		thresholds,
		weights,
		evidencing: extra?.evidencing ?? [],
	});

	// An alias is reuse, not duplication: `type X = Y` stands for Y itself. The
	// verdict is `alias` (shown under Inheritance), never a duplicate.
	const alias = aliasPair(a, b);
	if (alias)
		return verdict(
			{
				confidence: 0.9,
				kind: KIND.Alias,
				tier: "alias",
				reason: `alias: ${alias.alias.name} is an alias of ${alias.target.name} — inheritance, not duplication`,
			},
			{ contributions: { ...zero, inheritance: sig.inheritance?.score ?? 1 }, evidencing: ["inheritance"] },
		);

	// A closed set of values is the same whoever spells it: an enum, a literal
	// union, or the two together. Equal sets ARE a full duplicate.
	const sameValues = sameValueSet(a, b);
	if (sameValues)
		return verdict(sameValues, { contributions: { ...zero, values: 1 }, evidencing: ["values"] });

	// Fast paths: structural facts that make a pair a duplicate no matter what
	// the weighted signal blend says. They set the KIND and the number; the
	// thresholds still decide the tier.
	const storeCopy = isStoreModelCopy(a, b);
	if (storeCopy) {
		const type = a.kind === "type" ? a : b;
		const store = a.storeModel ? a : b;
		const conf = Math.min(
			0.95,
			round(0.5 * storeCopy.evidence.overlap + 0.5 * storeCopy.evidence.typeAgreement + 0.45),
		);

		return verdict(
			{
				confidence: conf,
				kind: KIND.Duplicate,
				reason: `store-model copy: ${type.name} duplicates the shape of store model ${store.name} (overlap ${storeCopy.evidence.overlap.toFixed(2)}, typeAgreement ${storeCopy.evidence.typeAgreement.toFixed(2)})`,
			},
			{ contributions: { ...zero, properties: storeCopy.score }, evidencing: ["properties", NAME_KEY] },
		);
	}

	// A full value-tree match under different names is a renamed copy: the values
	// decide, the shape signals stand down.
	const valuesEvidence =
		sig.values && sig.values.hasEvidence !== false && sig.values.evidence ? sig.values.evidence : null;
	const valuesIdentical = valuesEvidence && valuesEvidence.identical;
	if (valuesIdentical)
		return verdict(
			{
				confidence: 0.93,
				kind: KIND.Duplicate,
				reason: `renamed copy: ${a.name} and ${b.name} hold identical values under different names`,
			},
			{ contributions: { ...zero, values: 1 }, evidencing: ["values"] },
		);

	// When the two entities carry comparable values that DIFFER, a shape match is
	// not a duplicate: same field names/types with different contents is two
	// configs sharing a shape — a PARTIAL. The kind is geometry, so the values
	// veto the duplicate word, never the seriousness.
	const valuesDiffer = Boolean(valuesEvidence) && !valuesEvidence.identical;

	// A VALUES-ONLY pair: both entities are value carriers (config objects, enums,
	// literal unions) with no structural identity signal of their own — no shared
	// property names, no methods, no signature, no heritage. For such a pair the
	// values ARE the identity: a partial value overlap grades the pair directly
	// (two configs sharing most of their values are similar even when every key
	// was renamed; an enum and a union sharing all but one member are similar).
	// The structural blend would score this near zero because every structural
	// signal is empty, hiding a real value correspondence.
	const structuralEvidence = ["properties", "methods", "signature", "inheritance"].some(
		(k) => hasEvidence(sig[k]) && (sig[k].score ?? 0) > 0,
	);
	if (valuesEvidence && !structuralEvidence) {
		const vScore = sig.values.score ?? 0;
		const vKind = valuesEvidence.identical ? KIND.Duplicate : KIND.Partial;

		return verdict(
			{
				confidence: round(vScore),
				kind: vKind,
				reason: `values-only pair: ${a.name} and ${b.name} share ${vScore.toFixed(2)} of their values (no structural identity)`,
			},
			{ contributions: { ...zero, values: vScore }, evidencing: ["values"] },
		);
	}

	const identical = valuesDiffer ? null : isLiteralOfType(a, b) || isIdenticalShape(a, b, sig);
	if (identical)
		return verdict(identical, {
			contributions: { ...zero, properties: sig.properties.score },
			evidencing: ["properties"],
		});

	// The identity budget is the full weight the identity signals carry by default;
	// `combine` re-distributes it over whichever of them have evidence for this
	// pair and adds the always-on `name` share on top (see matcher/index.ts).
	const blended = combine(sig, weights);
	const confidence = blended.score;
	const kind = geometry.duplicate && !valuesDiffer ? KIND.Duplicate : KIND.Partial;
	const shape = geometry.equal.length
		? `equal ${geometry.equal.join(", ")}`
		: geometry.subsets.length
			? `contained ${geometry.subsets.join(", ")}`
			: "no equal set";
	const reason =
		`confidence ${confidence.toFixed(2)} ` +
		`(properties ${(sig.properties?.score ?? 0).toFixed(2)}, methods ${(sig.methods?.score ?? 0).toFixed(2)}, ` +
		`signature ${(sig.signature?.score ?? 0).toFixed(2)}, values ${(sig.values?.score ?? 0).toFixed(2)}, name ${(sig.name?.score ?? 0).toFixed(2)}, inheritance ${(sig.inheritance?.score ?? 0).toFixed(2)})` +
		` [${kind}: ${shape}]` +
		(blended.evidencing.length < IDENTITY_KEYS.length ? ` [evidence: ${[...blended.evidencing, NAME_KEY].join(", ")}]` : "");

	return verdict({ confidence, kind, reason }, {
		contributions: blended.contributions,
		evidencing: [...blended.evidencing, NAME_KEY],
	});
};

// Decide ONCE over a list of raw candidates. Each candidate is turned into a
// single *fact* the tree-builder can assemble with no further judgement:
//
//   subset       -> { type: "inclusion", parent, child, score }
//                   parent is the larger shape, child the smaller one. `score`
//                   is how much of the parent the child covers (jaccard) — a
//                   child that is nearly the whole parent scores close to 1.
//   intersection -> { type: "extract", left, right, shared, score, suggest }
//                   `shared` is the list of common property names that AGREE ON
//                   THE CANONICAL TYPE (only those can be lifted into one shared
//                   type); `score` is the overlap of the two shapes; `suggest`
//                   names the shared type and lists the same-name/different-type
//                   fields as a caveat, so the evidence is never silently lost.
const sharedNames = (a, b, ignored) => {
	const list = [...ignored];
	const facts = typeFacts(memberNames(a, list), memberNames(b, list));

	return { same: facts.same, differ: facts.differ };
};

// Fraction of shared property names whose canonical type agrees (1 when there
// are no shared names — no evidence to discount). Same definition as
// matcher/methods.ts so the fact score and the old-pipeline signal agree.
const typeAgreement = (a, b) => {
	const amap = new Map((a.properties || []).map((p) => [p.name, p.type]));
	const bmap = new Map((b.properties || []).map((p) => [p.name, p.type]));
	let shared = 0;
	let agree = 0;
	for (const [name, type] of amap) {
		if (bmap.has(name)) {
			shared += 1;
			if (typesAgree(type, bmap.get(name))) agree += 1;
		}
	}

	return shared === 0 ? 1 : agree / shared;
};

// Shape size on the SAME name set the containment test uses — the ignored
// members are stripped, so a shape that is small after filtering but carries
// many ignored props (id, name, code, ...) is not mistaken for the larger one.
const filteredNameSize = (e, ignored) =>
	new Set((e.properties || []).map((p) => p.name).filter((n) => n && !ignored.has(n))).size;

const decideFacts = (candidates, opts?) => {
	const T = { ...DEFAULTS.tuning.properties, ...((opts.tuning || {}).properties || {}) };
	const ignored = new Set(opts.ignoredMembers || []);
	const facts = [];
	for (const c of candidates || []) {
		const { a, b, kind, rawMetrics } = c;
		if (kind === "subset") {
			// Orient by the filtered shape size (the same set the matcher used to
			// decide containment), not raw length, so ignored props cannot flip
			// the parent/child orientation of a subset.
			const [parent, child] = filteredNameSize(a, ignored) >= filteredNameSize(b, ignored) ? [a, b] : [b, a];
			// A name-only 1.00 is "too round": discount by the fraction of shared
			// names whose types disagree, so only a genuine name+type match hits 1.
			const score = round(rawMetrics.jaccard * (1 - T.typeDiscount * (1 - typeAgreement(parent, child))));
			facts.push({ type: "inclusion", parent, child, score, rawMetrics });
		} else if (kind === "intersection") {
			const { same: shared, differ } = sharedNames(a, b, ignored);
			// Score with the SAME properties matcher the pair path uses, so the two
			// paths agree on a pair's similarity. Raw overlap (inter/min) saturates
			// to 1.00 for any identical filtered name set; the matcher's small/tiny
			// /single-shared/generic discounts pull a tiny full-overlap pair below it.
			const score = round(shapeScore(a, b, { ignoredMembers: ignored, tuning: T }).score);
			const caveat = differ.length ? ` (same name, different type: ${differ.join(", ")})` : "";
			facts.push({
				type: "extract",
				left: a,
				right: b,
				shared,
				score,
				suggest: `extract a shared type for ${shared.join(", ")}${caveat}`,
				rawMetrics,
			});
		}
	}

	return facts;
};

// ── One pair, one verdict ────────────────────────────────────────────────────
// Owner's rule: one pair — one finding. The KIND is decided ONCE, by geometry
// (equal sets → duplicate, a strict subset → partial), and the seriousness once,
// by the user's thresholds; nothing re-decides either afterwards. Aliases are
// reuse, not duplication, and are never a pair verdict.
/** One pair, decided: the single funnel a candidate goes through. Null when the
 *  pair is the same symbol twice (a re-export is not a duplicate) or when the
 *  verdict is below every tier. */
const matchPair = (a, b, opts?) => {
	if (sameSymbol(a, b)) return null;
	const o = opts ?? {};
	const signals = matchSignals(a, b, o);
	const decision = decide(a, b, { signals, weights: o.weights, thresholds: o.thresholds, ignored: o.ignoredMembers });
	if (!decision.tier) return null;

	return { a, b, decision, tier: decision.tier, kind: decision.kind, reason: decision.reason };
};

/** The same pair is reachable through several shared keys (a property name, a
 *  value leaf, a base): keep the strongest verdict and never report `a b` and
 *  `b a` as two findings. */
type PairKeyed = { a: { id?: string }; b: { id?: string }; decision: { confidence?: number } };
const dedupPairs = <T extends PairKeyed>(matches: readonly T[]): T[] => {
	const best = new Map<string, T>();
	for (const match of matches) {
		const key = [match.a.id, match.b.id].sort().join("::");
		const seen = best.get(key);
		if (!seen || (match.decision.confidence ?? 0) > (seen.decision.confidence ?? 0)) best.set(key, match);
	}

	return [...best.values()];
};

export {
	decide,
	decideFacts,
	dedupPairs,
	matchPair,
	geometryOf,
	resolveWeights,
	resolveThresholds,
	DEFAULT_WEIGHTS,
	DEFAULT_THRESHOLDS,
};
