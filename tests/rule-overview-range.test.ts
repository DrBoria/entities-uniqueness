import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const overview = require("../dist/overview.js");
const { matchSide } = require("../dist/catalog-record.js");

const pluginDir = path.resolve(__dirname, "..");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("the page the ESLint rule writes", () => {
	it("shows both sides of a match over their whole range, not one line each", async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eu-overview-"));
		const outPath = path.join(dir, "entities-overview.html");
		const bucket = overview.overviewFor({ root: pluginDir, overviewPath: outPath });

		// What `computeLiveMatches` hands over: each side through `matchSide`.
		overview.recordFile(bucket, "catalog-record.ts", 2);
		overview.recordMatch(bucket, {
			a: matchSide({ name: "serializeEntity", sourceFile: "catalog-record.ts", line: 7, endLine: 27, kind: "function", framework: null }),
			b: matchSide({ name: "Bucket", sourceFile: "overview.ts", line: 40, endLine: 49, kind: "type", framework: null }),
			confidence: 0.91,
			tier: "error",
			reason: "renamed copy",
		});
		await sleep(1500);

		const html = fs.readFileSync(outPath, "utf8");
		const open = html.indexOf('type="application/json"');
		const start = html.indexOf(">", open) + 1;
		const data = JSON.parse(html.slice(start, html.indexOf("</script>", start)));
		const pair = data.pairs[0];

		expect(pair.left.startLine).toBe(7);
		expect(pair.left.endLine).toBe(27);
		expect(pair.left.lines).toHaveLength(21);
		expect(pair.right.startLine).toBe(40);
		expect(pair.right.endLine).toBe(49);
		expect(pair.right.lines).toHaveLength(10);
		fs.rmSync(dir, { recursive: true, force: true });
	});
});
