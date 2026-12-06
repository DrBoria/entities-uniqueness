# @md-code/entities-uniqueness

An ESLint rule that finds semantically close **entities** — classes, interfaces, type aliases,
object literals, factory functions, and framework shapes (zod schemas, mobx stores, redux/zustand
state, class-validator models) — across the workspace.

Unlike a "duplicate a canonical component" tool, it analyzes the **whole included set against
itself**: every entity is compared with every other, so near-duplicates and extraction
opportunities surface wherever they live.

The rule is the only interface: no CLI, no flags, no config file of its own. The files it looks
at are the files ESLint lints under it; the numbers come from the one option object in the ESLint
config. The first lint builds a local SQLite index, later lints reuse it.

## Usage

The package is an ordinary ESLint plugin: add it to `plugins`, switch the rule on in
`rules`.

```js
// eslint.config.js
const entities = require("@md-code/entities-uniqueness").plugin;

module.exports = [
	{
		files: ["src/**/*.{ts,tsx}"],
		plugins: { "md-code-entities": entities },
		rules: { "md-code-entities/entities-uniqueness": "error" },
	},
];
```

The namespace and the rule id are fixed by the plugin (`md-code-entities/entities-uniqueness`);
registering it under another name makes the index lookup empty.

## Options

Every key of the rule's options object is optional; the default is used when the key is absent.
`SCHEMA` is built from these same defaults, so a key that is not listed here is a config error.
The files the rule reads are not among these keys: the index is exactly what the ESLint config
scopes to this rule (`files` / `ignores`), so the lint's own scope is the tool's scope. The
workspace root is the directory ESLint runs in.

| Key                   | Default                                                          | Meaning                                                                      |
| --------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `tsconfig`            | `null`                                                           | tsconfig used for path aliases and `extends` following                       |
| `requireExported`     | `false`                                                          | count only exported entities                                                 |
| `ignoredMembers`      | `[]`                                                             | member names that never count as evidence (`id`, `onClick`, …)               |
| `knownDuplicates`     | `[]`                                                             | pairs of globs whose duplication is accepted: `[[globA, globB], ...]`        |
| `weights`             | `{properties: 0.2, methods: 0.25, signature: 0.2, values: 0.15, name: 0.15, inheritance: 0.05}` | signal weights                    |
| `thresholds`          | `{error: 0.85, extract: 0.5, warn: 0.35}`                        | confidence cut-offs for the error / warn tiers and the extraction hint       |
| `tuning`              | (per-matcher numbers, see `config/defaults.ts`)                  | partial overrides of any tuning section                                      |
| `memory`              | `{budgetMb: 512, chunkFiles: 50}`                                | heap the run plans for, and how many files go into one worker chunk |
| `program` | `{batchFiles: 400, minBatchFiles: 50}` | How many files of one island are parsed in one batch, and the smallest batch worth opening a program for          |
| `overviewPath`        | `false`                                                          | **Off by default — no page is written.** A path writes the HTML overview there; `false` keeps it off |
| `progress`            | `true`                                                           | progress on stderr while the index builds                                    |
| `pairs`               | `false`                                                          | write the full pair list next to the page                                    |
| `verbose`             | `false`                                                          | extra per-stage output                                                       |
| `maxPairsPerFinding`  | `50`                                                             | pairs shown per finding in the page (the file keeps them all)                |

The legacy spellings `ignoredProperties`, `memoryBudget`, `overview`, `report`, `pairsPerFinding`
and `catalog` are still accepted, are not documented, and never fail a lint.

The index's own knobs — `canonTie`, `queryBatch`, `memoryWatchSteps`, `builderLivenessMs` —
are defaults in `config/defaults.ts`, not a second list of options to document.

## The index and its messages

The index lives in `node_modules/.cache/md-code/entities-uniqueness/entities.sqlite`. While
the first build runs, every linted file gets one file-level diagnostic:

```text
index is being built — N of M
```

Before the file list of the index is known the total is unknown and the text is just `index is being built`. If
the build fails (or times out), the diagnostic says so and the file is not checked until the next
successful build.

## Reading the report

- **Diagnostics** — one message per entity in a pair, naming the other entity, its path and the
  reason (`duplicate` above the error threshold, `near-duplicate` above the warn threshold).
- **Groups of duplicates** — after the duplicate verdicts, in the terminal report and on the
  overview page: the pairs folded into connected components (`eu_groups` in the index), so a chain
  `A ≈ B`, `B ≈ C` is one group of three. Each group names its canonical member — the one the
  others point at — or, when the graph has no hub, the verdict to extract the shared shape.
- **Catalog** — `reports/entities-catalog.json`: compact per-entity records without source
  text, the stable input for tooling.
- **Overview page** — `overviewPath`, `reports/entities-overview.html` by default: aggregates,
  groups and the pair evidence,
  with the pair texts streamed from separate files so the page itself stays small.
- **Pairs** — `reports/entities-pairs/<n>.json` when `pairs` is on: the full evidence for
  every finding, including the pairs past `maxPairsPerFinding`.

## Recent changes

- The pair engine uses the single `lanes` entry — the same contract as
  `@md-code/component-uniqueness` and `@md-code/utils-uniqueness`; the two-column board
  is `buildPairBoard`.
- `overviewPath` is **off by default**, and `false` is a valid value: the schema accepts
  both a path and the switch.
