"use strict";

// A COMPLETE FLAT CONFIG, not a function: the scope of a run is whatever this
// file says it is. `dist/` and `tests/` are ignored here, so ESLint lists two
// files for the sheet and the rule must never read the other two.

const parser = require("@typescript-eslint/parser");
const plugin = require("@md-code/entities-uniqueness").plugin;

module.exports = [
	// The config files themselves are tooling, not sources: only `.ts` files are
	// linted, and `dist/` and `tests/` are out of the project's scope.
	{ ignores: ["**/dist/**", "**/tests/**", "**/*.cjs"] },
	{
		files: ["**/*.ts"],
		languageOptions: { parser },
		plugins: { "md-code-entities": plugin },
		rules: {
			"md-code-entities/entities-uniqueness": ["error", {}],
		},
	},
];
