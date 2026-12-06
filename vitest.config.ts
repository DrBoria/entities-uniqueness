import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		// Tests import the report models from `tests/Model` by package alias: a
		// relative `../Model/...` is not allowed, and the package export map only
		// points at `dist`.
		alias: {
			"@md-code/entities-uniqueness/tests": fileURLToPath(new URL("./tests", import.meta.url)),
			"@md-code/sections": fileURLToPath(new URL("../sections", import.meta.url)),
		},
	},
	test: {
		include: ["tests/**/*.test.ts"],
		testTimeout: 120000,
		hookTimeout: 120000,
	},
});
