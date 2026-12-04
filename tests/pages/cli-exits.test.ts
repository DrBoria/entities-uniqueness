"use strict";

// The CLI exits, and it exits fast: the rule over one real sheet prints its report
// and returns. This is the guard against the known eu defect — a run that prints
// the whole report and then never returns because the index keeps an event-loop
// handle alive.

import path from "node:path";
import { describe, expect, it } from "vitest";
import { findingsOfReport, runReferenceSheet, type ReportFormat } from "@md-code/utils/tests";

const PACKAGE_DIR = path.resolve(__dirname, "../..");

const REPORT: ReportFormat = {
	headings: { error: /^##\s+Errors\b/, warning: /^##\s+Warnings\b/ },
	summary:
		/Found (?<duplicate>\d+) duplicate pair\(s\) and (?<partial>\d+) partial pair\(s\)(?:\s*Folded into (?<group>\d+) group\(s\))?/,
};

describe("cli exits", () => {
	it("eslint over one sheet prints its report and exits by itself", async () => {
		const started = Date.now();
		const run = await runReferenceSheet({
			packageDir: PACKAGE_DIR,
			plugin: "md-code-entities",
			rule: "entities-uniqueness",
			catalog: "entities-catalog.json",
			folder: path.join(PACKAGE_DIR, "tests/references"),
			sheet: "Duplicates/duplicates/methods",
			keep: true,
			timeoutMs: 120_000,
			catalogKeys: { groups: ["groupsOfDuplicates"], partials: ["partials"] },
			readFindings: (stderr) => findingsOfReport(stderr, REPORT),
		});
		const elapsed = Date.now() - started;
		// 1 is "findings were printed", not a failure: the process returned on its own.
		expect([0, 1]).toContain(run.code);
		expect(run.stderr).toContain("# Entity similarity report");
		// The sheet has two files: a run that takes longer than the whole reference
		// suite says the index is holding the process open.
		expect(elapsed).toBeLessThan(120_000);
	}, 150_000);
});
