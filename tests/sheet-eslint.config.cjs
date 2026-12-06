"use strict";

// The config a reference sheet is linted with. It exports a FUNCTION so the
// runner can hand a sheet its own rule options; the plugin is resolved by its
// package name, exactly as a consumer of the published package would.
//
// There is no canonical folder here: entities are compared against every other
// entity of the linted set, so `a.ts` and `b.ts` are two peers of one corpus.

module.exports = (ruleOptions) => [
	{
		files: ["**/*.ts", "**/*.tsx"],
		languageOptions: { parser: require("@typescript-eslint/parser") },
		plugins: { "md-code-entities": require("@md-code/entities-uniqueness").plugin },
		rules: {
			"md-code-entities/entities-uniqueness": ["error", { ...(ruleOptions?.[0] ?? {}) }],
		},
	},
];
