import { afterAll, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const { Linter } = require("eslint");
const plugin = require("../dist/index.js");

// The page is written by the RULE, so the rule path is the one that has to be
// proven: an ESLint `Linter` with this plugin, a real file on disk, the exit-hook
// write. What the page states per pair — the confidence, the resolved weights and
// each signal's share of the verdict — exists only in the `decision` the engine
// returned; a route that keeps just the confidence prints "0% × 0.00" beside a
// pair that scored 0.7.
const dirs: string[] = [];
const pluginDir = path.dirname(new URL(import.meta.url).pathname);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterAll(() => {
	for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

// Deliberately plain ES: ESLint's own parser has to accept the file, and the rule
// parses it again itself (ts-morph) — the two entities are the same class twice.
const CLASS_BODY = `export class %%NAME%% {
	id = "";
	name = "";
	email = "";
	avatar = "";
	label() {
		return this.name;
	}
	initials() {
		return this.name.slice(0, 1);
	}
}
`;

const workspace = () => {
	// Inside the package on purpose: `Linter` only applies a flat config to a file
	// its `files` patterns match relative to the working directory, and ESLint must
	// not be fed a path in /tmp that no config is declared for.
	const root = fs.mkdtempSync(path.join(pluginDir, "tmp-rule-page-"));
	dirs.push(root);
	fs.mkdirSync(path.join(root, "canon"), { recursive: true });
	fs.mkdirSync(path.join(root, "app"), { recursive: true });
	fs.writeFileSync(path.join(root, "canon", "user-card.ts"), CLASS_BODY.replace("%%NAME%%", "UserCard"));
	fs.writeFileSync(path.join(root, "app", "member-card.ts"), CLASS_BODY.replace("%%NAME%%", "MemberCard"));

	return root;
};

const readPayload = (outPath: string) => {
	const html = fs.readFileSync(outPath, "utf8");
	const open = html.indexOf('type="application/json"');
	const start = html.indexOf(">", open) + 1;

	return JSON.parse(html.slice(start, html.indexOf("</script>", start)));
};

describe("what the page states beside a pair the rule found", () => {
	it("the decision the engine made, not placeholders", async () => {
		const root = workspace();
		const outPath = path.join(root, "entities-overview.html");
		const filename = path.join(root, "app", "member-card.ts");
		const linter = new Linter();
		const messages = linter.verify(
			fs.readFileSync(filename, "utf8"),
			{
				files: ["**/*.ts"],
				languageOptions: { ecmaVersion: 2022, sourceType: "module" },
				plugins: { "md-code-entities": plugin },
				rules: {
					"md-code-entities/entities-uniqueness": [
						"error",
						{
							root,
							roots: ["."],
							exportPath: "reports/entities-catalog.json",
							overviewPath: "entities-overview.html",
							// The shared index is not what this test is about: parse the files.
							indexPath: "off",
						},
					],
				},
			},
			filename,
		);

		expect(messages.filter((m) => m.severity === 2)).not.toHaveLength(0);
		// The page is written from a debounced exit hook: one debounce interval.
		await sleep(1500);
		const data = readPayload(outPath);
		expect(data.findings.length).toBeGreaterThan(0);

		const [finding] = data.findings;
		// The numbers the pair actually scored…
		expect(finding.confidence).toBeGreaterThan(0.4);
		// …the weights the decision was made with (never the empty object)…
		expect(Object.values(finding.decision.weights).some((w: number) => w > 0)).toBe(true);
		// …and a signal row with a real score and share, not a placeholder.
		const applied = finding.decision.signals.filter((s: any) => s.applied);
		expect(applied.length).toBeGreaterThan(0);
		const top = [...applied].sort((a: any, b: any) => b.contribution - a.contribution)[0];
		expect(top.score).toBeGreaterThan(0);
		expect(top.contribution).toBeGreaterThan(0);
		// The headline sentence says which signal carried the verdict, and how much.
		expect(finding.decision.headline).toContain(top.label);
		expect(finding.decision.headline).not.toMatch(/\b0%/);
	});
});
