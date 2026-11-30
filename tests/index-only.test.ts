import { afterAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const pluginDir = path.resolve(__dirname, "..");
const mainJs = path.join(pluginDir, "dist", "main.js");

// `--index-only` is a WARM: it fills this tool's section of the shared index and
// says nothing about the workspace. The catalog is a separate artefact with a
// separate caller (`--out`, which `pnpm index:warm` passes), so a bare
// `--index-only --no-config` must not drop one into the stand's `reports/`.
const dirs: string[] = [];
const workspace = () => {
	const root = fs.mkdtempSync(path.join(pluginDir, "tmp-index-only-"));
	dirs.push(root);
	fs.mkdirSync(path.join(root, "model"), { recursive: true });
	fs.writeFileSync(
		path.join(root, "model", "user.ts"),
		'export type User = { id: string; name: string; email: string };\n\nexport class Account {\n\tid = "";\n\tname = "";\n\temail = "";\n}\n',
	);

	return root;
};

afterAll(() => {
	for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

// The tool writes its progress to stderr, its findings to stdout: a warm reads
// as one stream.
const run = (root: string, args: string[]) => {
	const out = spawnSync(process.execPath, [mainJs, ...args], {
		cwd: root,
		encoding: "utf8",
		timeout: 240000,
	});
	if (out.status !== 0) throw new Error(`exit ${out.status}: ${out.stderr}`);

	return `${out.stdout}${out.stderr}`;
};

const warm = (root: string, extra: string[] = []) =>
	run(root, [
		"--index-only",
		"--no-config",
		"--repo-root",
		".",
		"--roots",
		"model",
		"--index",
		path.join(root, "file-index.jsonl"),
		...extra,
	]);

describe("--index-only writes the index and nothing else", () => {
	it("leaves no catalog behind when no --out was given", () => {
		const root = workspace();
		const out = warm(root);

		expect(out).toContain("index only: no catalog written");
		expect(fs.existsSync(path.join(root, "file-index.jsonl"))).toBe(true);
		expect(fs.existsSync(path.join(root, "reports", "entities-catalog.json"))).toBe(false);
	});

	it("writes the catalog when the caller names it", () => {
		const root = workspace();
		warm(root, ["--out", "reports/named-catalog.json"]);

		expect(fs.existsSync(path.join(root, "reports", "named-catalog.json"))).toBe(true);
		expect(fs.existsSync(path.join(root, "reports", "entities-catalog.json"))).toBe(false);
	});
});
