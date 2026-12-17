"use strict";

// ── ONE GROUP, ONE MESSAGE ──────────────────────────────────────────────────
//
// A group of duplicates is ONE finding. Its message is the group's OWN picture:
// every pair inside it (one line per connection), and under each connection the
// correspondences the page draws as lanes, grouped by the page tab they belong
// to. Each item is one drawn connection: `name a.ts:4 ↔ b.ts:4`.
//
//   Group of duplicates:
//     src/a.ts ↔ src/b.ts
//       Properties — id a.ts:4 ↔ b.ts:4; title a.ts:5 ↔ b.ts:5
//     src/a.ts ↔ src/c.ts
//       Properties — id a.ts:4 ↔ c.ts:4
//
// The text is built from the SAME `LinksBySignal` answer the page draws, so the
// rule and the «CLI Output» block can never word one group differently.

import { SIGNAL_ORDER } from "@md-code/entities-uniqueness/constants";
import { signalOf } from "@md-code/entities-uniqueness/report/errorTypes/vocabulary/labels";
import type { LinksBySignal } from "@md-code/entities-uniqueness/report/links/table";

/** One drawn correspondence: a name on the left and its twin on the right. */
export interface GroupMessageItem {
	readonly name: string;
	readonly leftPath: string;
	readonly leftLine: number;
	readonly rightPath: string;
	readonly rightLine: number;
}

/** One page tab: its label and the connections drawn under it. */
export interface GroupMessageCategory {
	readonly label: string;
	readonly items: readonly GroupMessageItem[];
}

/** One pair inside the group: the two files, and the tabs between them. */
export interface GroupMessageConnection {
	readonly leftPath: string;
	readonly rightPath: string;
	readonly categories: readonly GroupMessageCategory[];
}

/** Everything the message states: one connection per pair in the group. */
export interface GroupMessageInput {
	readonly connections: readonly GroupMessageConnection[];
}

/** One pair whose lanes are already resolved. */
export interface GroupLinkSource {
	readonly leftPath: string;
	readonly rightPath: string;
	readonly links: LinksBySignal;
}

const baseName = (path: string): string => {
	const at = path.lastIndexOf("/");

	return at < 0 ? path : path.slice(at + 1);
};

const itemText = (item: GroupMessageItem): string =>
	`${item.name} ${baseName(item.leftPath)}:${item.leftLine} ↔ ${baseName(item.rightPath)}:${item.rightLine}`;

/**
 * The connections of one group, from the pair's own lanes: a link is printed
 * only when both ends sit on a line the page can draw. The first link on a line
 * pair wins, so a property and its type are one row, not two.
 */
export const groupConnectionsOf = (sources: readonly GroupLinkSource[]): readonly GroupMessageConnection[] => {
	// ONE FILE PAIR IS ONE DRAWN LINE, however many declarations were paired in
	// it: two copies inside one file are two items of the same connection, not two
	// identical header lines. The first source fixes the order; later ones only add
	// items the first did not draw.
	const byPair = new Map<string, { leftPath: string; rightPath: string; items: Map<string, GroupMessageItem[]>; seen: Set<string> }>();
	for (const source of sources) {
		const connectionKey = `${source.leftPath}=>${source.rightPath}`;
		let connection = byPair.get(connectionKey);
		if (connection === undefined) {
			connection = { leftPath: source.leftPath, rightPath: source.rightPath, items: new Map(), seen: new Set() };
			byPair.set(connectionKey, connection);
		}
		for (const signal of SIGNAL_ORDER) {
			for (const link of source.links[signal] ?? []) {
				const left = link.left;
				const right = link.right;
				if (!left || !right) continue;
				if (typeof left.line !== "number" || typeof right.line !== "number") continue;
				const key = `${left.line}:${right.line}`;
				if (connection.seen.has(key)) continue;
				connection.seen.add(key);
				connection.items.set(signal, [
					...(connection.items.get(signal) ?? []),
					{
						name: left.name || right.name,
						leftPath: source.leftPath,
						leftLine: left.line,
						rightPath: source.rightPath,
						rightLine: right.line,
					},
				]);
			}
		}
	}

	return [...byPair.values()].map((connection) => ({
		leftPath: connection.leftPath,
		rightPath: connection.rightPath,
		categories: SIGNAL_ORDER.flatMap((signal) => {
			const items = connection.items.get(signal) ?? [];

			return items.length === 0 ? [] : [{ label: signalOf(signal).label, items }];
		}),
	}));
};

/** The whole message a group of duplicates carries. */
export const groupMessageOf = (input: GroupMessageInput): string => {
	const lines = ["Group of duplicates:"];
	for (const connection of input.connections) {
		lines.push(`  ${connection.leftPath} ↔ ${connection.rightPath}`);
		for (const category of connection.categories) {
			if (category.items.length === 0) continue;
			lines.push(`    ${category.label} — ${category.items.map(itemText).join("; ")}`);
		}
	}

	return lines.join("\n");
};
