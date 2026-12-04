import path from "node:path";
import { fileURLToPath } from "node:url";

import { findingsOfReport, referenceSheets, runReferenceSheet, type ReportFormat } from "@md-code/utils/tests";
import { expect, it } from "vitest";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const folder = path.join(packageDir, "tests/references");

// The headings and the totals sentence THIS report writes. The runner parses no
// report vocabulary of its own; every word below is the entity tool's.
const REPORT: ReportFormat = {
	headings: { error: /^##\s+Errors\b/, warning: /^##\s+Warnings\b/ },
	summary:
		/Found (?<duplicate>\d+) duplicate pair\(s\) and (?<partial>\d+) partial pair\(s\)(?:\s*Folded into (?<group>\d+) group\(s\))?/,
};

// The kind a row's id prints in front of `:` → the code the sheet speaks. This
// engine stores every pair under one message id, whatever row group it lands in.
const CODES = { duplicate: "duplicate", partial: "duplicate", group: "duplicate" } as const;

const input = {
	packageDir,
	plugin: "md-code-entities",
	rule: "entities-uniqueness",
	catalog: "entities-catalog.json",
	folder,
	catalogKeys: { groups: ["groupsOfDuplicates"], partials: ["partials"] },
	readFindings: (stderr: string) => findingsOfReport(stderr, REPORT),
	codes: CODES,
};

for (const sheet of referenceSheets(folder)) {
	it(sheet, async () => {
		const run = await runReferenceSheet({ ...input, sheet });

		expect({ missing: run.comparison.onlyLeft, unexpected: run.comparison.onlyRight }).toEqual({ missing: [], unexpected: [] });
	}, 180_000);
}
