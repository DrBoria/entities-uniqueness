"use strict";

// The SIGNATURE model: the entity NAME plus, for methods the two entities
// CORRESPOND on (exact name or near-miss rename — the same pairing the methods
// matcher uses), whether the parameter TYPES and return types agree. A name is
// part of a signature, so the entity names are the first row here (there is no
// separate Name group). One row per corresponding method, `same` when the
// canonical shape key matches.
//
// AN OVERLOAD IS ITS OWN ROW: two `get` declarations describe two signatures, so
// each gets its own parameter/return ribbons — a shared first parameter never
// stands for the second overload's parameter list.

import { nameScore, nameTokens, score, sigKey, shapesAgree, signatureAgreement } from "@md-code/entities-uniqueness/matcher/signature";
import { pairMembers } from "@md-code/entities-uniqueness/matcher/methods";
import { alignMembers, byMemberName, memberKey } from "@md-code/entities-uniqueness/report/matchers/members";
import { ignoredOf } from "@md-code/entities-uniqueness/report/matchers/effective";

const build = (left, right, opts = {}) => {
	if (!left || !right) return null;
	// Only the effective methods are compared: an ignored member never gets a
	// signature row (and so never a ribbon / red mark).
	const ignored = ignoredOf(opts);
	const keep = (m) => !ignored.has(m.name);
	const A = byMemberName(left.methods, keep);
	const B = byMemberName(right.methods, keep);
	const pairs = pairMembers(new Set(A.keys()), new Set(B.keys()));
	const rows = [];
	for (const member of alignMembers(A, B, pairs)) {
		const a = member.left;
		const b = member.right;
		// A surplus overload has no counterpart to compare with: the Methods tab
		// shows it as a one-sided member, the signature has nothing to say.
		if (a === null || b === null) continue;
		const ka = sigKey(a);
		const kb = sigKey(b);
		// The matcher's OWN per-position verdicts — the report places ribbons for
		// exactly these details instead of re-comparing types itself.
		const agreement = signatureAgreement(a, b);
		rows.push({
			name: member.name,
			key: member.key,
			left: {
				key: memberKey(member.name, a),
				params: a.params ?? [],
				paramTypes: a.paramTypes ?? [],
				returnType: a.returnType ?? "",
				...(a.line ? { line: a.line } : {}),
			},
			right: {
				key: memberKey(member.renamed ?? member.name, b),
				params: b.params ?? [],
				paramTypes: b.paramTypes ?? [],
				returnType: b.returnType ?? "",
				...(b.line ? { line: b.line } : {}),
			},
			// Per-parameter-position agreement + the return verdict, one detail each.
			paramRibbons: agreement.params,
			returnSame: agreement.returnType.same,
			same: shapesAgree(a, b),
			sim: member.sim,
			...(member.renamed === undefined ? {} : { renamed: member.renamed }),
		});
	}
	const signal = score(left, right, opts);

	// The entity-name comparison (tokens + edit distance) lives inside Signature.
	const name = nameScore(left, right, opts);
	const aTokens = nameTokens(left.name ?? "");
	const bTokens = nameTokens(right.name ?? "");
	const bSet = new Set(bTokens);
	const nameModel = {
		left: { name: left.name ?? "", tokens: aTokens },
		right: { name: right.name ?? "", tokens: bTokens },
		common: aTokens.filter((t) => bSet.has(t)),
		score: name.score,
		hasEvidence: name.hasEvidence,
		evidence: name.evidence,
	};

	return {
		rows,
		sharedCount: rows.length,
		matchingCount: rows.filter((r) => r.same).length,
		name: nameModel,
		score: signal.score,
		hasEvidence: signal.hasEvidence,
		evidence: signal.evidence,
	};
};

export { build };
