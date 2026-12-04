"use strict";

// THE MEMBER CORRESPONDENCE — one OVERLOAD at a time.
//
// Members are paired by NAME first (the fuzzy pairing the score grades: exact
// names, then near-miss renames), and INSIDE one name by the method's canonical
// SHAPE — `sigKey`, `(string):T | undefined` — because a name is not a member
// when the name is overloaded.
//
// The correspondence used to be keyed by the name alone: a `Map` built with
// `set(name, method)` kept the LAST overload and dropped the one before it, so
// `get<T>(section: string, …)` and `get<T>(section: string, defaultValue: T)`
// were ONE entry and the diff painted one of the two lines — the other, though
// byte-identical on both sides, stayed unmarked.
//
// An overload whose shape has no counterpart on the other side is a SURPLUS
// declaration: it gets its own one-sided row (and stays unmarked), never merged
// into the paired one.

import { sigKey } from "@md-code/entities-uniqueness/matcher/signature";

/** A method as the report models hold it: the name plus the shape `sigKey` reads. */
export interface Member {
	readonly name?: string;
	readonly params?: unknown[];
	readonly paramTypes?: unknown[];
	readonly returnType?: string;
}

/** One name correspondence the methods matcher graded (exact or a rename). */
export interface NamePair {
	readonly left: string;
	readonly right: string;
	readonly similarity: number;
	readonly exact: boolean;
}

/** One row of the correspondence: both sides, or one when the member is surplus. */
export interface MemberRow<M extends Member> {
	/** The name of the LEFT member (the right one when the row is right-only). */
	readonly name: string;
	readonly left: M | null;
	readonly right: M | null;
	readonly shared: boolean;
	readonly exact: boolean;
	readonly sim: number;
	/** The right side's own spelling, when the pair is a rename. */
	readonly renamed?: string;
	/** Identity of THIS member — name plus canonical shape, unique per overload. */
	readonly key: string;
}

/** The identity of one member: its name plus the shape that tells its overloads apart. */
export const memberKey = (name: string, member: Member): string => `${name}${sigKey(member)}`;

/** Members of one side, grouped by the name the pairing works on, in source order. */
export const byMemberName = <M extends Member>(
	methods: readonly M[] | undefined,
	keep: (member: M & { name: string }) => boolean = () => true,
): Map<string, M[]> => {
	const map = new Map<string, M[]>();
	for (const member of methods ?? []) {
		if (!member || !member.name) continue;
		if (!keep(member as M & { name: string })) continue;
		const list = map.get(member.name) ?? [];
		list.push(member);
		map.set(member.name, list);
	}

	return map;
};

/** Same-shape overloads of one name, paired in declaration order. */
const byShape = <M extends Member>(lefts: readonly M[], rights: readonly M[]) => {
	const taken = new Set<number>();
	const pairs: { left: M; right: M }[] = [];
	for (const left of lefts) {
		const at = rights.findIndex((right, index) => !taken.has(index) && sigKey(right) === sigKey(left));
		if (at === -1) continue;
		taken.add(at);
		const right = rights[at];
		if (right) pairs.push({ left, right });
	}

	return { pairs, lefts: lefts.filter((left) => !pairs.some((pair) => pair.left === left)), rights: rights.filter((_, index) => !taken.has(index)) };
};

/**
 * The correspondence of two sides, as rows: the graded name pairs first — split
 * into their overloads by shape, then the leftovers paired positionally (a
 * rename that also changed a type is still one corresponding member) — then every
 * member the other side does not declare, as a one-sided row.
 */
export const alignMembers = <M extends Member>(
	left: ReadonlyMap<string, readonly M[]>,
	right: ReadonlyMap<string, readonly M[]>,
	pairs: readonly NamePair[],
): MemberRow<M>[] => {
	const rows: MemberRow<M>[] = [];
	const row = (one: M | null, other: M | null, pair: NamePair): MemberRow<M> => {
		const member = one ?? other;
		const shared = one !== null && other !== null;
		const name = one?.name ?? pair.left;

		return {
			name,
			left: one,
			right: other,
			shared,
			exact: shared && pair.exact,
			sim: shared ? pair.similarity : 0,
			...(shared && pair.left !== pair.right ? { renamed: pair.right } : {}),
			key: memberKey(name, member ?? {}),
		};
	};
	for (const pair of pairs) {
		const shaped = byShape(left.get(pair.left) ?? [], right.get(pair.right) ?? []);
		for (const hit of shaped.pairs) rows.push(row(hit.left, hit.right, pair));
		// A shape that changed on one side (`fetchTicket(id: string)` →
		// `fetchTicket(id: number)`) is the SAME member renamed-and-retyped: pair the
		// leftovers in order, so the row keeps its graded similarity.
		const positional = Math.min(shaped.lefts.length, shaped.rights.length);
		for (let index = 0; index < positional; index += 1)
			rows.push(row(shaped.lefts[index] ?? null, shaped.rights[index] ?? null, pair));
		for (const one of shaped.lefts.slice(positional)) rows.push(row(one, null, pair));
		for (const other of shaped.rights.slice(positional)) rows.push(row(null, other, pair));
	}
	const pairedLeft = new Set(pairs.map((pair) => pair.left));
	const pairedRight = new Set(pairs.map((pair) => pair.right));
	for (const [name, members] of left)
		if (!pairedLeft.has(name))
			for (const member of members) rows.push(row(member, null, { left: name, right: name, similarity: 0, exact: false }));
	for (const [name, members] of right)
		if (!pairedRight.has(name))
			for (const member of members) rows.push(row(null, member, { left: name, right: name, similarity: 0, exact: false }));

	return rows;
};

/** How many members one side declares — overloads counted one by one. */
export const memberCount = <M extends Member>(members: ReadonlyMap<string, readonly M[]>): number => {
	let total = 0;
	for (const list of members.values()) total += list.length;

	return total;
};
