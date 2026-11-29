import { afterAll, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { normalizeOptions } = require("../dist/config.js");

const scratch: string[] = [];
afterAll(() => {
	for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

describe("exportPath", () => {
	it("names the catalog file, or the folder that holds it", () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "eu-export-"));
		scratch.push(root);
		fs.mkdirSync(path.join(root, "cleanup-tools", "reports"), { recursive: true });

		const base = { root, roots: ["."] };
		expect(normalizeOptions({ ...base, exportPath: "reports/entities-catalog.json" }).exportPath).toBe("reports/entities-catalog.json");
		expect(normalizeOptions({ ...base, exportPath: "cleanup-tools/reports/" }).exportPath).toBe(path.join("cleanup-tools/reports/", "entities-catalog.json"));
		expect(normalizeOptions({ ...base, exportPath: "cleanup-tools/reports" }).exportPath).toBe(path.join("cleanup-tools/reports", "entities-catalog.json"));
		expect(normalizeOptions({ ...base }).exportPath).toBe("reports/entities-catalog.json");
	});
});
