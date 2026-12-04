"use strict";

// The METHODS model: the two behaviour sets side by side, member by member.
//
// A method present on both sides is a shared row; the SIGNATURE signal decides
// whether the parameters/return type also agree. Names are aligned the way the
// properties model aligns property names — and a one-letter rename is graded,
// not dropped: `fetchTicket` ↔ `fetchTirket` is a shared row at its similarity,
// so the Methods tab paints the correspondence instead of reading 0%.
//
// AN OVERLOAD IS ITS OWN MEMBER: `get<T>(section: string)` and
// `get<T>(section: string, defaultValue: T)` are two rows (see `members`), so the
// diff paints BOTH declaration lines instead of the last one only.

import { pairMembers, score } from "@md-code/entities-uniqueness/matcher/methods";
import { alignMembers, byMemberName, memberCount, memberKey } from "@md-code/entities-uniqueness/report/matchers/members";
import { ignoredOf } from "@md-code/entities-uniqueness/report/matchers/effective";

/** Names no entity owns as behaviour: a constructor's own members. */
const MEMBER_NOISE_NAMES = ["new", "call"];

const sideOf = (m, name) =>
	m
		? {
				name,
				key: memberKey(name, m),
				params: m.params ?? [],
				returnType: m.returnType ?? "",
				...(m.line ? { line: m.line } : {}),
			}
		: null;

const build = (left, right, opts = {}) => {
	if (!left || !right) return null;
	const ignored = ignoredOf(opts);
	const keep = (m) => !MEMBER_NOISE_NAMES.includes(m.name) && !ignored.has(m.name);
	const A = byMemberName(left.methods, keep);
	const B = byMemberName(right.methods, keep);
	// The FULL correspondence the score grades: exact names first, then near
	// misses — so the rows and the number never disagree (a rename is a shared
	// row at its similarity, not two "unique" stubs).
	const pairs = pairMembers(new Set(A.keys()), new Set(B.keys()));
	const rows = alignMembers(A, B, pairs).map((member) => ({
		name: member.name,
		key: member.key,
		left: sideOf(member.left, member.name),
		right: sideOf(member.right, member.renamed ?? member.name),
		shared: member.shared,
		same: member.exact,
		sim: member.sim,
		...(member.renamed === undefined ? {} : { renamed: member.renamed }),
	}));
	const signal = score(left, right, opts);

	return {
		rows,
		sharedCount: rows.filter((r) => r.shared).length,
		leftCount: memberCount(A),
		rightCount: memberCount(B),
		score: signal.score,
		hasEvidence: signal.hasEvidence,
		evidence: signal.evidence,
	};
};

export { build };
