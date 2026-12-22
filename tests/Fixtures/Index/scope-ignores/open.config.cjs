"use strict";

// The same sheet with NO ignores: the two files the other config hides from
// ESLint join the scope, so the linted count must grow.

const parser = require("@typescript-eslint/parser");
const plugin = require("@md-code/entities-uniqueness").plugin;

module.exports = [
	// The same project with NO source-folder ignores: only the tooling files are
	// left out, so `dist/x.ts` and `tests/t.ts` join the scope.
	{ ignores: ["**/*.cjs"] },
	{
		files: ["**/*.ts"],
		languageOptions: { parser },
		plugins: { "md-code-entities": plugin },
		rules: {
			"md-code-entities/entities-uniqueness": ["error", {}],
		},
	},
];
