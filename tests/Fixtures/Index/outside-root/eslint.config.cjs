"use strict";

// The policy of this sheet: only the `signature` sign is weighed (weights are
// not renormalised, §5.0); the threshold is the product default — see README.md.
// The product's default policy (config/schema.ts) stays the document's own.
const parser = require("@typescript-eslint/parser");
const { createSagaRule } = require("@md-code/eslint-plugin/rule/create-saga-rule");
const product = require("@md-code/entities-uniqueness");
const rule = createSagaRule(product.euPlugin);

module.exports = [
        {
                files: ["**/*.ts", "**/*.tsx"],
                languageOptions: {
                        parser,
                        ecmaVersion: 2022,
                        sourceType: "module",
                        parserOptions: { ecmaFeatures: { jsx: true } },
                },
                plugins: { md: { rules: { "entities-uniqueness": rule } } },
                settings: {
                        memory: { budgetMb: 1024, batchSize: 200 },
                        concurrency: { normalizeWorkers: 1, matchWorkers: 1, rescheduleEvery: 20 },
                },
                rules: {
                        "md/entities-uniqueness": [
                                "error",
                                {
                                        reportHtmlPath: "report.html",
                                        weights: { methods: 0, signature: 1, inheritance: 0, values: 0 },
                                        threshold: 0.504,
                                },
                        ],
                },
        },
];
