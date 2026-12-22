# @md-code/entities-uniqueness

An ESLint rule that finds semantically close **entities** — classes, interfaces, type aliases,
object literals, factory functions, and framework shapes (zod schemas, mobx stores, redux/zustand
state, class-validator models) — across the workspace.

Unlike a "duplicate a canonical component" tool, it analyzes the **whole included set against
itself**: every entity is compared with every other, so near-duplicates and extraction
opportunities surface wherever they live.

The rule is the only interface: no CLI, no flags, no config file of its own. The files it looks
at are the files ESLint lints under it plus the configured `entitiesFolder`; the numbers come
from the one option object in the ESLint config. The first lint builds a local SQLite index,
later lints reuse it. The output is the standard ESLint output — nothing else is written to
`stdout` or `stderr`.

```mermaid
flowchart LR
    A["Linted files<br/>+ entitiesFolder"] --> I[("entities.sqlite")]
    I --> M["Match<br/>properties · methods · signature · values · inheritance"]
    M --> G["Group<br/>connected duplicates"]
    M --> R["Finding"]
    G --> R
```

A pair is compared on five categories:

| Category         | What is compared                                                              |
| ---------------- | ----------------------------------------------------------------------------- |
| **Properties**   | The member names and the type of each shared property                          |
| **Methods**      | Method names, parameter types and counts, return types                         |
| **Signature**    | The entity name, spelled and worded                                             |
| **Values**       | Set members and literal leaves                                                 |
| **Inheritance**  | Shared base types and aliases of one another                                   |

Each category produces a score in `0..1`; the weighted scores are summed with the confidence
of the evidence into one score, and a pair is a finding when that score reaches
`decision.threshold`. The severity of every message is the severity the consumer configures
for the rule — the rule has no severity of its own.

## Usage

The package is an ordinary ESLint plugin: add it to `plugins`, switch the rule on in
`rules`. `eslint >=8.40.0` is a peer dependency; `@md-code/sections` is an optional peer,
needed only for the HTML page (`overviewPath`). Node `>=22.13`.

```js
// eslint.config.js
const entities = require("@md-code/entities-uniqueness").plugin;

module.exports = [
	{
		files: ["src/**/*.{ts,tsx}"],
		plugins: { "md-code-entities": entities },
		rules: {
			"md-code-entities/entities-uniqueness": [
				"error",
				{ overviewPath: "reports/entities-overview.html" },
			],
		},
	},
];
```

The namespace and the rule id are fixed by the plugin (`md-code-entities/entities-uniqueness`);
registering it under another name makes the index lookup empty. `plugin` is the whole ESLint
plugin; `rule` is the same object without the plugin wrapper, and
`@md-code/entities-uniqueness/rule` exports it on its own. The lint root is the directory
ESLint runs in.

### Files outside the lint root

`entitiesFolder: ["../../packages/types"]` names a folder that leaves the project. It is
then a lint root of its own: the ESLint config that applies to it decides which files it
holds, so the `ignores` of that config apply there too. Every path — in the index, in the
page and in a message — is spelled relative to the lint root
(`packages/types/src/history.ts`); no absolute machine path is ever printed.

A rule that is on while ESLint lists no file for the project is a configuration error, not a
clean workspace: the build fails and every file gets `indexFailed` saying so. The same goes
for an `entitiesFolder` that names no file.

## Options

Every key of the rule's options object is optional; the default is used when the key is
absent. `SCHEMA` is built from the same defaults, so the table is the schema: a key that is
not listed here is a configuration error. A nested object deep-merges over the defaults —
one rule weight is enough to override, the rest of the category survives — and a key
unknown at any depth is rejected too. The files the rule reads are not among these keys:
the index is exactly what the ESLint config scopes to this rule (`files` / `ignores`) plus
`entitiesFolder`.

| Key                   | Default                                                                      | Meaning                                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `categories`          | `properties 0.6, methods 0.15, signature 0.15, values 0.05, inheritance 0.05`, each with its rules | The five categories of the verdict: the weight of each, and what one agreement of each rule is worth (`scoreWeight`, `evidenceWeight`). |
| `confidence`          | `{ alpha: 1, beta: 1, m: 5, penaltyExponent: 1, decay: 0.5 }`                 | How agreement turns into confidence: small evidence is trusted less than a large one.                                             |
| `decision`            | `{ threshold: 0.41 }`                                                        | The one cut: a pair is a finding when its score reaches it.                                                                      |
| `ignoredMembers`      | `[]`                                                                         | Member names that never take part in a comparison (`id`, `onClick`, …)                                                           |
| `knownDuplicates`     | `[]`                                                                         | The path globs whose duplicates are already known. A file matching one glob and its candidate matching a different glob are a declared pair — refused; the same glob or no match keeps reporting. |
| `entitiesFolder`      | `[]`                                                                         | Folders whose entities are compared with the linted ones; a folder may sit outside the lint root.                                |
| `groupMinMembers`     | `3`                                                                          | How many entities make a group of duplicates. Two is the floor: two entities are an ordinary pair.                               |
| `tsconfig`            | `null`                                                                       | tsconfig used for path aliases and `extends` following; `null` is ts-morph's default.                                            |
| `requireExported`     | `false`                                                                      | Count only exported entities                                                                                                      |
| `overviewPath`        | `false`                                                                      | **Off by default — no page is written.** A path writes the HTML page there; `false` keeps it off.                                 |
| `indexPath`           | `node_modules/.cache/md-code/entities-uniqueness`                            | The folder the index is stored in, relative to the lint root.                                                                    |
| `indexFile`           | `entities.sqlite`                                                             | The index's file name inside `indexPath`.                                                                                        |
| `importsFile`         | `imports.sqlite`                                                              | The import graph's file name inside `indexPath`; the graph decides which files parse together.                                   |
| `bundleFile`          | `bundle.prebuilt.js`                                                          | The file name of the prebuilt page bundle inside the package's own build folder.                                                 |
| `progress`            | `true`                                                                       | Accepted; the rule writes nothing to the streams, so it changes no output.                                                        |
| `memory`              | `{ budgetMb: 512, chunkFiles: 50 }`                                          | Heap the run plans for, and how many files go into one chunk.                                                                    |
| `queryBatch`          | `400`                                                                        | How many paths or keys one SQL `IN (...)` batch carries.                                                                         |
| `builderLivenessMs`   | `1800000`                                                                     | How old a builder's heartbeat may get before a waiter treats the build as dead and starts its own.                               |

## Messages

Every message of the rule is one of five message ids. The three finding ids carry the same
sentence in the terminal and on the page; the two index ids are what a file gets while the
index cannot answer.

| Message id           | Text                                                                                                                                              |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `duplicate`          | `` `BaseTelemetryClient` repeats `BaseTelemetryClient` — score 0.67 (properties 0.73, methods 0.92, signature 0.51, values 0.00, inheritance 0.33) `` |
| `duplicatedPart`     | `` `TUIAppProps` repeats a part of `UseExtensionHostOptions` — score 0.45 (…) `` — the shapes only partly correspond, or their values disagree        |
| `groupOfDuplicates`  | `Group of duplicates:` followed by one block per pair of files — the format is below                                                               |
| `indexBuilding`      | `index is being built — N of M` (or `index is being built` while the scope is still unknown)                                                       |
| `indexFailed`        | `index build failed — <reason>; this file is not checked until it is built`                                                                         |

A pair is reported once, on the first line of one of its entities. When both sides only use
a declaration they share, it was removed from both before the comparison, and the sentence
says so: `… — compared without shared usage: LucideIcon`.

A score is printed as a plain number with two decimals and the five category scores that
produced it — never a percentage.

### A group is one message

Three or more entities that duplicate each other (`groupMinMembers`) are one finding: the
pairs are folded into one multi-line message, filed once. A pair folded into a group prints
nothing of its own.

```text
    3:1  error  Group of duplicates:
    src/core/features/chat/tree/store.ts ↔ src/core/state/ChatTreeStore.ts
      Properties — id store.ts:4 ↔ ChatTreeStore.ts:4; role store.ts:5 ↔ ChatTreeStore.ts:5; …
    src/core/features/chat/tree/store.ts ↔ webview-ui/src/features/chat/tree/store.tsx
      Properties — id store.ts:4 ↔ store.tsx:5; role store.ts:5 ↔ store.tsx:6; …  md-code-entities/entities-uniqueness
```

One block per pair of files (`fileA ↔ fileB`); under it, one line per category, made of the
correspondences the page draws as lines between the two sides:
`name file:line ↔ file:line`. The first file of a block is the anchor of the group — the
member the others point at — the same one the page keeps on the left.

The message is filed at the anchor when ESLint visits it, else at the first member it does
visit. A group with no member among the files ESLint hands this rule has nowhere to print,
so it is neither stored nor drawn.

A group whose pairs name no anchor — a mutual pair, a clique, an even ring — is several
entities that coincide; the page says so and suggests extracting their common shape.

## The index

The index lives in `indexPath` / `indexFile` — by default
`node_modules/.cache/md-code/entities-uniqueness/entities.sqlite`. It is a cache: deleting
it costs one build and changes no verdict. It is rebuilt when the tool's own version, its
code, the scoring engine's version, the options the verdict reads, the scope or a source
file changes.

- **In the ESLint CLI** the rule waits for the build and reports what it stored.
- **In an editor** the rule never waits: while the first build runs every file gets one
  file-level `indexBuilding` diagnostic; the build then runs in the background and the file
  on screen is judged live — its buffer text against the stored corpus.
- **A failed build** (`indexFailed`) names its reason; the file is not checked until the
  next successful build.

## The page is opt-in

`overviewPath` is `false` by default: a run prints the CLI report only. Name a path
(`overviewPath: "reports/entities-overview.html"`) and the same run also writes a
self-contained HTML page; nothing else is written — no catalog, no folder of pair files. It
is rewritten on every run, warm or not.

- **Summary, By folder, Findings** — what the run concluded, where, and one row per
  finding: a pair is one row, a group is one row with the badge `Group of duplicates`.
- **A row opens two sides, never more** — one entity on the left and one other on the
  right, with the code of both and a line between every compared member. Category tabs
  (`Properties`, `Methods`, `Signature`, `Values`, `Inheritance`) switch which lines are
  drawn.
- **A group has tabs** — under `other:` one tab per other member (`A = B`, `A = C`,
  `A = D`). A tab changes the right side only; the left side, the badge and the selected
  row stay. A group always has two or more tabs; two entities are an ordinary pair and
  have none.
- **CLI Output** — under the code, the message ESLint printed for this finding, byte for
  byte; a group's message stays multi-line.

The page is built from what the run decided: the count of rows is the count of the rule's
messages, and the file, line and score of a row are those of its message.

## Layout

| Path                       | What it holds                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------- |
| `index.ts`                 | the plugin barrel: `plugin`, `rule`, `rules`                                        |
| `rules/index.ts`           | what this rule hands to the shared shell: the finding ids, how the options resolve, what the index answers for a file (`createSharedRule` builds the ESLint rule: `schema`, `defaultOptions`, `messages`, `create`) |
| `config/defaults.ts`       | `OPTIONS`, `DEFAULTS` and `SCHEMA` built from them; the evidence rubric            |
| `config/paths.ts`          | the path and glob matchers                                                          |
| `constants.ts`             | the vocabulary: rule id, categories, rules, kinds, codes                            |
| `index/options.ts`         | `resolveOptions`: the options resolved once per process                             |
| `index/workflow.ts`        | `ensure`, `findingsFor`, `findingsLive`                                             |
| `index/worker.ts`          | the build phases, run inside the worker thread                                      |
| `index/store.ts`           | the SQLite schema and every SQL statement                                           |
| `decision-maker.ts`        | the pairing, the kind of a pair and the one sentence of a pair                      |
| `report/findings.ts`       | a decided pair → one reportable message                                             |
| `report/groups.ts`         | the groups of duplicates: connected pairs and their anchor                          |
| `report/group-message.ts`  | the message of a group, built from the same connections the page draws              |
| `report/write.ts`          | the page, written by the worker                                                     |
| `@md-code/eslint-plugin`  | the shared ESLint shell of every md-code rule, imported: which files ESLint lints for this rule and what `entitiesFolder` holds (`scope`), the option schema and merge, the rule shell with the one failure handler, the cold-build progress line |
| `normalizer/`, `matcher/`, `filter/`, `links/`, `frameworks/` | the comparison engine and the framework readers       |

## Scripts

| Script        | Runs                                                     |
| ------------- | -------------------------------------------------------- |
| `build`       | `clean` → `tsc -p tsconfig.json` → `prebuild:report`      |
| `typecheck`   | `tsc -p tsconfig.json --noEmit`                           |
| `test`        | `vitest run`                                              |
| `lint`        | `eslint .`                                                |
| `format`      | Prettier over the package's `ts/tsx/js/jsx/css/json`       |
| `clean`       | Removes `dist/`                                           |
