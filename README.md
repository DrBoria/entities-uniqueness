# @md-code/entities-uniqueness

An ESLint rule that finds entities (classes, interfaces, object shapes, constructor
functions) whose **members — methods, properties, signatures, inheritance and values —**
duplicate the ones you should have declared once, and reports a similarity verdict against
a threshold.

The package exports the tool description `euPlugin` (namespace `eu`); the shared shell
`@md-code/eslint-plugin` turns it into a standard ESLint v9 rule. One plugin, one
namespace, one core. The only interface is the ESLint rule: no CLI, no flags, no config
file of its own.

## Install

```sh
pnpm add -D @md-code/entities-uniqueness
```

| Dependency | Where | Why |
| --- | --- | --- |
| `eslint` `>=9.30.0` | peer | the rule is an ESLint v9 rule with flat-config semantics |
| `@md-code/eslint-plugin` | `dependencies` | the shared shell: session, index, storage, report, `createSagaRule`, `createEslintPlugin` |
| `@md-code/utils` | `dependencies` | shared normalization, hashing, scoring and CSR helpers |
| `@md-code/sections` | **optional** peer | styles helpers for the HTML page |

Node `>=22.13` (the index lives in SQLite through `node:sqlite`).

## Use

```js
// eslint.config.cjs
const { createEslintPlugin } = require("@md-code/eslint-plugin");
const { createSagaRule } = require("@md-code/eslint-plugin/rule/create-saga-rule");
const { euPlugin } = require("@md-code/entities-uniqueness");

const plugin = createEslintPlugin(
	{ name: "md-code-entities", version: "0.4.0" },
	{ "entities-uniqueness": createSagaRule(euPlugin) },
);

module.exports = [
	{
		files: ["**/*.{ts,tsx}"],
		plugins: { "md-code-entities": plugin },
		rules: { "md-code-entities/entities-uniqueness": "error" },
	},
];
```

`euPlugin` is the tool description (a `SagaRulePlugin`), not an ESLint plugin object;
there is no `require("@md-code/entities-uniqueness").plugin` — wire it through
`createEslintPlugin` as above. The rule id is `md-code-entities/entities-uniqueness`. The
rule emits messages of the form `` `app` repeats `canon` — score …``; the severity is the
one you configure for the rule.

## File scope

The set of files the rule indexes and compares is decided **only by ESLint's own flat
config**: the `files` globs (brace globs and nested config objects included), the global
`ignores`, and `basePath`. The shared shell resolves the selection with ESLint's own
`ConfigArray` (`@eslint/config-array`) semantics — not a re-implementation. There is **no
rule-level `ignores` option**. When the flat config carries no `files` patterns at all,
the extension of the file ESLint is visiting is the only filter.

## HTML report

The HTML report is **opt-in** through `reportHtmlPath` (a rule option;
`context.settings.reportHtmlPath` is the plugin-level fallback). Omitted, `false`, `null`
or an empty string → **no HTML file is written at all**. A non-empty string turns the
report on: it is written atomically to that path, relative to the lint root.

## Canonical folders and layers

`entitiesFolder` (default `[]`) lists the canonical reference folders, **outermost first**,
relative to the lint root or absolute. An outer folder may be duplicated by an inner one
(a file in `packages/entities/src/` belongs to both layers); a record is never a duplicate
of another record on its own layer — such a pair is dropped. With folders declared, the
pair is oriented app → canon. An empty list means every record is a candidate and a canon:
EU compares every selected pair without canonical orientation.

## Options

All keys are optional; the schema rejects unknown keys (`additionalProperties: false`).
Defaults come from `EU_DEFAULT_POLICY` / `EU_DEFAULT_CONFIG` in `config/schema.ts`:

| Option | Default | Meaning |
| --- | --- | --- |
| `weights` | `{ methods: 0.45, signature: 0.35, inheritance: 0.1, values: 0.1 }` | weight of each comparison category (partial object) |
| `ruleWeights` | `{}` | rule name → weight, used as both scoreWeight and evidenceWeight; an unlisted rule defaults to 1 |
| `threshold` | `0.504` | the score a pair must reach to be a finding |
| `confidence` | `{ alpha: 2, beta: 1, m: 2.0, penaltyExponent: 1.0, decay: 0.5 }` | evidence confidence: how agreement turns into confidence (partial object) |
| `normalizeVersion` | `6` | version of the normalizer the L1 hash is taken over |
| `framework` | `"react"` | single project framework |
| `capabilities` | `[]` | run capability constants (layer hashes) |
| `indexSpecVersion` | `1` | version of the posting/edge key specification |
| `dfEpoch` | `1` | document-frequency epoch of the index |
| `matchVersion` | `3` | version of the match form (stale cached blobs are dropped) |
| `filters` | `[]` | filter names to skip |
| `ignoredMembers` | `[]` | member names the matcher skips |
| `knownDuplicates` | `[]` | path globs: a pair of files on two different globs is a declared pair, refused by the known-duplicates filter |
| `policyVersion` | `1` | version of the policy the L4 hash is taken over |
| `minPartSize` | `3` | smallest partial duplicate in normal-form nodes |
| `containmentThreshold` | `0.24` | minimum Jaccard containment of the records' non-stop key sets for pair selection |
| `entitiesFolder` | `[]` | canonical reference folders, outermost first (see «Canonical folders and layers») |
| `tsconfig` | `null` | explicit tsconfig(s) for this consumer: a path, a list of paths, or `null` — the nearest `tsconfig.json` upward is used |
| `reportHtmlPath` | `false` | output path of the atomic HTML report; omitted / `false` → no report |

## Shared run settings (`context.settings`)

The shared shell reads these, all optional — omit them and the defaults apply. A present
non-finite value is an error naming the key:

| Setting | Default | Meaning |
| --- | --- | --- |
| `memory.budgetMb` | `512` | SQLite budget in MB (decides mmap size) |
| `memory.batchSize` | `200` | input ids per normalization batch |
| `concurrency.normalizeWorkers` | `2` | worker threads for the normalization phase |
| `concurrency.matchWorkers` | `4` | worker threads for the matching phase |
| `concurrency.rescheduleEvery` | `20` | Project reschedules between file batches |