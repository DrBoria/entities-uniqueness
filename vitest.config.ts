import { resolve } from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		alias: {
			"@md-code/entities-uniqueness/tests": resolve(__dirname, "tests"),
		},
	},
	test: {
		include: ["tests/**/*.test.ts"],
		exclude: ["**/node_modules/**", "**/dist/**"],
		fileParallelism: false,
		testTimeout: 120_000,
	},
});
