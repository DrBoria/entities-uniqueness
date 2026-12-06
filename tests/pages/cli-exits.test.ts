"use strict";

// The CLI exits, and it exits fast: the rule over one real sheet prints its report
// and returns. This is the guard against the known eu defect — a run that prints
// the whole report and then never returns because the index keeps an event-loop
// handle alive.

import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runReferenceSheet } from "@md-code/utils/testing/references";
import { describe, expect, it } from "vitest";

const PACKAGE_DIR = path.resolve(__dirname, "../..");

describe("cli exits", () => {
	it("eslint over one sheet prints its report and exits by itself", async () => {
		const workDir = mkdtempSync(path.join(tmpdir(), "md-code-entities-uniqueness-exit-"));
		symlinkSync(path.join(PACKAGE_DIR, "..", "..", "node_modules"), path.join(workDir, "node_modules"), "dir");
		const started = Date.now();
		try {
			const run = await runReferenceSheet({
				sheetDir: path.join(PACKAGE_DIR, "tests/references/Duplicates/duplicates/methods"),
				workDir,
				eslintDir: path.join(PACKAGE_DIR, "node_modules/eslint"),
				configFile: path.join(PACKAGE_DIR, "tests/sheet-eslint.config.cjs"),
				ruleOptions: [],
				patterns: ["."],
				ruleId: "md-code-entities/entities-uniqueness",
				timeoutMs: 120_000,
			});
			const elapsed = Date.now() - started;
			// 1 is "findings were printed", not a failure: the process returned on its own.
			expect(run.timedOut).toBe(false);
			expect(run.exitCode).toBe(1);
			// The sheet's one pair is the message the run printed for the very same pair.
			expect(run.messages.some((message) => message.messageId === "duplicate"), run.stderr.slice(-2_000)).toBe(true);
			// The sheet has two files: a run that takes longer than the whole reference
			// suite says the index is holding the process open.
			expect(elapsed).toBeLessThan(120_000);
		} finally {
			rmSync(workDir, { recursive: true, force: true });
		}
	}, 150_000);
});
