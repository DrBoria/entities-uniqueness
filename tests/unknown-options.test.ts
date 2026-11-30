import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { normalizeOptions } = require("../dist/config.js");

const root = path.resolve(__dirname, "..");

describe("options", () => {
	it("an option the rule does not know is refused, not ignored", () => {
		expect(() => normalizeOptions({ root, weights: { core: 0.5, pace: 0.5 } })).toThrow(/unknown weights key\(s\): core, pace/);
		expect(() => normalizeOptions({ root, lanes: ["core"] })).toThrow(/unknown option\(s\): lanes/);
		expect(() => normalizeOptions({ root, weights: { properties: 1.5 } })).toThrow(/weights\.properties must be a number from 0 to 1/);
	});

	it("the lanes a weight may name", () => {
		const config = normalizeOptions({ root, weights: { properties: 0.3, methods: 0.2, signature: 0.2, values: 0, name: 0.1, inheritance: 0.2 } });
		expect(config.weights).toEqual({ properties: 0.3, methods: 0.2, signature: 0.2, values: 0, name: 0.1, inheritance: 0.2 });
	});
});
