import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { diffSheet, runReferenceSheet, type SheetExpectation } from "@md-code/utils/testing/references";
import { afterAll, expect, it } from "vitest";

// ── REFERENCE SHEETS AS THE BLACK-BOX TEST ─────────────────────────────────
//
// A sheet is a folder with the four things a case needs: `a.ts`, `b.ts`, a
// `README.md` (what the sheet proves and why) and an `expected.json` (the
// answer). The rule is run through the real ESLint CLI over a COPY of the sheet —
// the workspace is never written to — and only the public output is read: the
// messages of this rule.
//
// One test per sheet. Nothing here imports the rule, a matcher or a finding.

const testDir = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(testDir, "..");
const folder = path.join(testDir, "references");
const workDir = freshWorkDir("md-code-entities-uniqueness-");

/** A fresh work folder, linked to the workspace's modules so a copied sheet config resolves its plugins. */
function freshWorkDir(prefix: string): string {
	const dir = mkdtempSync(path.join(tmpdir(), prefix));
	symlinkSync(path.join(packageDir, "..", "..", "node_modules"), path.join(dir, "node_modules"), "dir");

	return dir;
}

afterAll(() => {
	rmSync(workDir, { recursive: true, force: true });
});

/** Every source file a sheet owns: its own, and those of sub-folders that are not sheets themselves. */
const sourcesUnder = (dir: string): string[] => {
	const sources: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const abs = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			if (existsSync(path.join(abs, "expected.json"))) continue;
			sources.push(...sourcesUnder(abs));
			continue;
		}
		if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) sources.push(abs);
	}

	return sources;
};

/** A group sheet groups its own files: it has no `a.ts`/`b.ts` pair and may place its sources in sub-folders. */
const isGroupSheet = (root: string, dir: string): boolean => {
	const parts = path.relative(root, dir).split(path.sep);

	return (parts[0] === "Duplicates" || parts[0] === "NOT_Duplicates") && parts.includes("groupOfDuplicates") && !parts.includes("partials");
};

/** Every folder under `root` that holds a complete sheet: its answer, its README and two or more sources. */
const sheetsUnder = (root: string): string[] => {
	const out: string[] = [];
	const visit = (dir: string): void => {
		const entries = readdirSync(dir, { withFileTypes: true });
		const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
		const pairSheet = files.includes("a.ts") && files.includes("b.ts");
		const complete =
			files.includes("expected.json") &&
			files.includes("README.md") &&
			(pairSheet || (isGroupSheet(root, dir) && sourcesUnder(dir).length >= 2));
		if (complete) out.push(dir);
		for (const entry of entries) {
			if (entry.isDirectory()) visit(path.join(dir, entry.name));
		}
	};
	for (const name of ["Duplicates", "NOT_Duplicates"]) visit(path.join(root, name));

	return out.sort();
};

type SheetFile = {
	findings: {
		path: string;
		line?: number | null;
		code: string;
		severity?: 1 | 2 | "error" | "warn";
		members?: { name: string; path: string; line: number }[];
	}[];
};

/** A sheet may spell severity the way ESLint does; the message carries 1 or 2. */
const severityOf = (value: 1 | 2 | "error" | "warn" | undefined): 1 | 2 | undefined =>
	value === "error" ? 2 : value === "warn" ? 1 : value;

const expectationsOf = (dir: string): readonly SheetExpectation[] => {
	const parsed = JSON.parse(readFileSync(path.join(dir, "expected.json"), "utf8")) as SheetFile;

	return parsed.findings.map((finding) => ({
		path: finding.path,
		line: finding.line ?? null,
		code: finding.code,
		severity: severityOf(finding.severity),
		...(finding.members === undefined ? {} : { members: finding.members }),
	}));
};

for (const sheet of sheetsUnder(folder)) {
	it(path.relative(folder, sheet), async () => {
		const run = await runReferenceSheet({
			sheetDir: sheet,
			workDir,
			eslintDir: path.join(packageDir, "node_modules/eslint"),
			configFile: path.join(testDir, "sheet-eslint.config.cjs"),
			ruleOptions: [],
			patterns: ["."],
			ruleId: "md-code-entities/entities-uniqueness",
			timeoutMs: 900_000,
		});
		const diff = diffSheet(run, expectationsOf(sheet));

		expect({
			missing: diff.missing,
			unexpected: diff.unexpected,
			severity: diff.severityMismatch,
			members: diff.members,
			run: diff.ok ? "ok" : run.stderr.slice(-2_000),
		}).toEqual({ missing: [], unexpected: [], severity: [], members: [], run: "ok" });
	}, 1_200_000);
}

/** The folder of an outside-root scenario: `app/` is the lint root, `ext/` its stated sibling. */
const OUTSIDE_ROOT = path.join(folder, "Index", "outside-root");

/** Run the sheet with ESLint STARTED INSIDE `app/`, so the stated sibling folder is outside the root. */
const outsideRootRun = (): string[] => {
	const runDir = mkdtempSync(path.join(tmpdir(), "md-code-entities-uniqueness-outside-"));
	try {
		cpSync(OUTSIDE_ROOT, runDir, { recursive: true });
		symlinkSync(path.join(packageDir, "..", "..", "node_modules"), path.join(runDir, "node_modules"), "dir");
		const eslint = path.join(packageDir, "node_modules", "eslint", "bin", "eslint.js");
		const run = spawnSync(
			process.execPath,
			[eslint, "--no-warn-ignored", "--config", "eslint.config.cjs", "-f", "json", "."],
			{ cwd: path.join(runDir, "app"), encoding: "utf8" },
		);
		if ((run.status !== 0 && run.status !== 1) || run.stdout.trim() === "") {
			throw new Error(`outside-root: eslint printed no JSON\n${run.stderr.slice(-2_000)}`);
		}
		const report = JSON.parse(run.stdout) as { filePath: string; messages: { ruleId?: string; line: number; messageId?: string; message: string; severity: number }[] }[];
		const found: string[] = [];
		for (const file of report) {
			for (const message of file.messages) {
				if (message.ruleId !== "md-code-entities/entities-uniqueness") continue;
				const filePath = path.relative(runDir, file.filePath).split(path.sep).join("/");
				found.push(`${filePath}:${String(message.line)}:${message.messageId ?? message.message}:${String(message.severity)}`);
			}
		}

		return found.sort();
	} finally {
		rmSync(runDir, { recursive: true, force: true });
	}
};

it("Index/outside-root", () => {
	const expected = expectationsOf(OUTSIDE_ROOT)
		.map((entry) => `${entry.path}:${String(entry.line)}:${entry.code}:${String(entry.severity)}`)
		.sort();

	expect(outsideRootRun()).toEqual(expected);
}, 900_000);
