// THE FOLDERS TREE: which folder holds which findings, read two ways — as node
// counts and as the list a reader gets when opening a folder.

import type { Locator } from "playwright";

import { numberOf, textOf, type ReportPage } from "@md-code/entities-uniqueness/tests/Model/page";

/** The counters one folder node states. */
export interface FolderCounts {
	path: string;
	count: number;
	duplicate: number;
	group: number;
	partial: number;
	error: number;
	warning: number;
}

/** One finding listed under an opened folder. */
export interface FolderRow {
	findingId: string;
	a: string;
	b: string;
	kind: string;
	tier: string;
	confidence: string;
}

/** The folders tree, as a test drives it. */
export interface FoldersModel {
	/** Every node of the tree, in reading order. */
	nodes(): Promise<FolderCounts[]>;
	/** The node of one folder, or `null` when the tree does not hold it. */
	node(path: string): Promise<FolderCounts | null>;
	/** The kind and tier counts of one folder, or `null` when it has no node. */
	nodeCounts(path: string): Promise<Omit<FolderCounts, "path" | "count"> | null>;
	/** Open one folder. */
	open(path: string): Promise<void>;
	/** The findings listed under the opened folder. */
	listed(): Promise<FolderRow[]>;
	/** `path/to/file.ts#Entity` → the folder that holds the file. */
	folderOf(entity: string): string;
}

const readNode = async (node: Locator): Promise<FolderCounts> => ({
	path: textOf(await node.getAttribute("data-path")),
	count: numberOf(await node.getAttribute("data-count")),
	duplicate: numberOf(await node.getAttribute("data-count-duplicate")),
	group: numberOf(await node.getAttribute("data-count-group")),
	partial: numberOf(await node.getAttribute("data-count-partial")),
	error: numberOf(await node.getAttribute("data-error")),
	warning: numberOf(await node.getAttribute("data-warning")),
});

/** A model over the folders tree of one report page. */
export const createFolders = (report: ReportPage): FoldersModel => {
	const nodes = async (): Promise<FolderCounts[]> => {
		const found: FolderCounts[] = [];
		for (const node of await report.findAll("folder-node")) {
			found.push(await readNode(node));
		}

		return found;
	};

	const folderOf = (entity: string): string => {
		const cut = entity.lastIndexOf("#");
		const file = cut < 0 ? entity : entity.slice(0, cut);
		const at = file.lastIndexOf("/");

		return at < 0 ? "." : file.slice(0, at);
	};

	return {
		nodes,
		node: async (path) => (await nodes()).find((node) => node.path === path) ?? null,
		nodeCounts: async (path) => {
			const found = (await nodes()).find((node) => node.path === path);
			if (found === undefined) return null;

			return {
				duplicate: found.duplicate,
				group: found.group,
				partial: found.partial,
				error: found.error,
				warning: found.warning,
			};
		},
		open: async (path) => {
			for (const node of await report.findAll("folder-node")) {
				if ((await node.getAttribute("data-path")) !== path) continue;
				await node.click();
				await report.page.waitForTimeout(50);

				return;
			}
			throw new Error(`folders: no node for ${path}`);
		},
		listed: async () => {
			const rows: FolderRow[] = [];
			for (const node of await report.findAll("folder-row")) {
				rows.push({
					findingId: textOf(await node.getAttribute("data-finding-id")),
					a: textOf(await node.getAttribute("data-a")),
					b: textOf(await node.getAttribute("data-b")),
					kind: textOf(await node.getAttribute("data-kind")),
					tier: textOf(await node.getAttribute("data-tier")),
					confidence: textOf(await node.getAttribute("data-confidence")),
				});
			}

			return rows;
		},
		folderOf,
	};
};
