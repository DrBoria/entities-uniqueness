# @md-code/entities-uniqueness

ESLint rule and CLI that find semantically close **entities** — classes, interfaces, type
aliases, object literals, factory functions, and framework shapes (zod schemas, mobx stores,
redux/zustand state, class-validator models) — across a set of files.

Unlike a "duplicate a canonical component" tool, this analyzes the **whole included set
against itself**: every entity is compared with every other, so you surface near-duplicates
and extraction opportunities wherever they live.

```mermaid
flowchart LR
    A["Included files<br/>classes · interfaces · types · zod · stores"] --> N["Normalize<br/>canonical types + framework shapes"]
    N --> M["Match<br/>properties · methods · signature · name · inheritance"]
    M --> D["Decide<br/>weighted confidence + tier"]
    D --> F["Filter<br/>usages · inheritance · framework residual"]
    F --> C["Cluster + Suggest<br/>shared base / shared type / subset"]
    C --> R["Report + Catalog"]
```

## Install

```sh
pnpm add -D @md-code/entities-uniqueness
```

| Package             | Where it comes from        | Why                                                                 |
| ------------------- | -------------------------- | ------------------------------------------------------------------- |
| `@md-code/utils`    | `dependencies`             | the shared file index and the repo-root helpers (installed for you) |
| `typescript`        | `dependencies`, `^5.5.0`   | every entity is parsed with the TypeScript compiler API             |
| `eslint` `>=8.40.0` | `peerDependencies`         | the rule is an ESLint rule; bring your own ESLint                    |
| `@md-code/sections` | **optional** peer `^0.3.0` | only the `--overview` page / `overviewPath` needs it (see below)    |

Installed for you as well (`dependencies`): `@reduxjs/toolkit` (redux state shapes),
`minimatch` (the globs) and `ts-morph` (the TypeScript AST).

Node `>=18`. The prebuilt overview bundle ships inside `dist/`, so a published install needs
no bundler, React or UI kit at all.

Minimal configuration — ESLint flat config plus one rule:

```js
// eslint.config.js
const plugin = require("@md-code/entities-uniqueness");

module.exports = [
	{
		files: ["src/**/*.{ts,tsx}"],
		plugins: { "md-code": plugin },
		rules: {
			// error tier → severity 2 (red).
			"md-code/entities-uniqueness": ["error", { roots: ["src"] }],
			// warn tier → severity 1 (yellow). ESLint fixes severity per RULE, so the
			// warn tier is a second rule; enable it to see the yellow findings.
			"md-code/entities-uniqueness-warn": ["warn", { roots: ["src"] }],
		},
	},
];
```

## Quick start

```sh
# 1. build the catalog and see what it finds (writes reports/entities-catalog.json).
#    Optional: with `cache: true` the rule refreshes this catalog itself on lint.
npx md-code-entities-uniqueness --roots src

# 2. lint — the rule reads that catalog and reports duplicates in the buffer
npx eslint src
```

Generate the catalog again whenever the scanned sources change; it is a build artifact and
should be gitignored. A plain `npx md-code-entities-uniqueness` with no flags uses the rule
options found in `eslint.config.js` (see [Configuration discovery](#configuration-discovery)).

From this repository, build the package once and drive the CLI on its `dist/` output:

```sh
pnpm build
node dist/main.js --roots packages/cli/src --report reports/entities-similarity.md
node dist/main.js --roots packages/cli/src --overview reports/entities-overview.html
```

`node dist/main.js --help` prints the authoritative flag list;
the table below is that list with the parser's types and defaults (plus `--overview`, which
the parser accepts and the usage line forgets).

## How confidence is scored

Each pair of entities is scored on five signals, each in `0..1`:

| Signal        | Weight | What it measures                                                    |
| ------------- | ------ | ------------------------------------------------------------------- |
| `properties`  | 0.25   | Jaccard + overlap of property names, blended with type agreement    |
| `methods`     | 0.30   | Jaccard + overlap of method names                                   |
| `signature`   | 0.20   | Of shared methods, how many agree on canonical params + return type |
| `name`        | 0.15   | Levenshtein + token overlap of the entity names                     |
| `inheritance` | 0.10   | Jaccard of `extends`/`implements` heritage                          |

**Two-pool model.** A signal that carries no information for a pair (e.g. two entities with
no methods) is _not_ a neutral 1.0 — it reports `hasEvidence: false` and scores 0. The `name`
signal is always on (names always exist); the other four participate only when they have
evidence. The identity budget (the `error` threshold, 0.85 by default) is re-normalized over
the evidencing signals only, so a pair with no methods is judged on properties + name alone
instead of getting a free 0.30 from an empty methods set.

**Properties signal details.** The raw name overlap (`0.6·jaccard + 0.4·overlap`) is blended
with _type agreement_ on the shared names: when shared keys disagree on canonical type
(`Record<K, string>` vs `Record<K, number>`), at most half of the name-overlap score is kept.
A _small-shape discount_ then pulls scores just under 1.00 when the union of property names
is tiny — two unrelated `{id, name}` seed records sharing two generic fields is not a 1.00
match. The evidence object exposes `jaccard`, `overlap`, `typeAgreement`, `aCount`, `bCount`,
`union`.

**Shape extraction.** The normalizer surfaces the _real_ shape of an entity:

- constructor parameter properties (`constructor(readonly from: string)`) are promoted to
  properties;
- numeric (`{1: ...}`) and computed keys are not semantic properties and are skipped;
- an object whose members are factory functions (`queryOptions: () => ({...})`) is scored on
  the **returned object's** members, not on a single `queryOptions` property — otherwise any
  two such objects would match at 1.00 on that one shared name.

Severity tiers:

| Tier      | Range         | Severity       | Meaning                                           |
| --------- | ------------- | -------------- | ------------------------------------------------- |
| `error`   | `≥ 0.85`      | error (2, red) | Near-duplicate — strong candidate to delete/merge |
| `extract` | `0.50 – 0.85` | error (2, red) | Strong extraction candidate                       |
| `warn`    | `0.35 – 0.50` | warn (1, yellow) | Weak similarity, informational                  |

Thresholds and weights are both configurable (see [Rule options](#rule-options)). Threshold
keys are `error`, `extract` and `warn`; an unknown/old key is a hard error listing the
accepted keys and what each means.

## What it reports

The ESLint rule fires on each entity that participates in a matched pair:

| messageId             | Fires when                                                                              | Severity                             |
| --------------------- | --------------------------------------------------------------------------------------- | ------------------------------------ |
| `duplicateEntity`     | The entity is a near-duplicate (tier `error`)                                           | error (2)                            |
| `nearDuplicateEntity` | The entity is an extraction candidate (tier `extract`) or weak similarity (tier `warn`) | extract → error (2); warn → warn (1) |
| `indexNotBuilt`       | The shared index is cold (see [Shared file index](#shared-file-index))                  | warn (1)                             |

The rule does **not** report a pair twice: an entity that matches several others is reported
once per matched partner, and the report and catalog carry the full picture — every pair with
**all five signal scores**, the clusters, and refactor suggestions.

## Rule options

The rule option object is validated against the schema in `index.ts` (`additionalProperties:
false`). Every key below is accepted; unknown keys are a configuration error.

Every entry point says so, not just the schema: `normalizeOptions` (the CLI and anything that
loads the options itself) refuses an unknown option key (`[entities-uniqueness] unknown option(s): …`), a
`weights` key that is not a lane (properties, methods, signature, values, name, inheritance), and a weight outside 0–1.

| Option              | Default                             | Notes                                                                                                                                                                                                                                     |
| ------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `root`              | nearest root marker (`.git`) above the linted file | Repo root. All relative paths resolve against it.                                                                                                                                                                          |
| `roots`             | `[]`                                | Directories to scan; required unless passed via `--roots`                                                                                                                                                                                  |
| `tsconfig`          | `null`                              | Explicit tsconfig path. Property types come from the checker, so a project without `paths`/`baseUrl` resolution reads aliased imports as `any`; the nearest `tsconfig.json` per file is the fallback                                 |
| `weights`           | see the table above                 | Per-signal weights                                                                                                                                                                                                                         |
| `thresholds`        | error 0.85, extract 0.50, warn 0.35 | Confidence cut-offs; only the keys `error`, `extract`, `warn` exist                                                                                                                                                                        |
| `tuning`            | `{}`                                | Every other numeric knob of the pipeline (candidate geometry, cluster link floor, suggester minimums, filter thresholds), merged per section over `DEFAULT_TUNING` in `tuning.ts`                                                          |
| `ignoredProperties` | `[]`                                | `string[]` of property/method names to ignore when scoring (e.g. `id`, `name`). Config-supplied only — the framework never invents a list. `ignoredMembers` is accepted as an alias. An ignored member produces no correspondence row, ribbon or red mark in any tab; the report models read the same effective member set the decision used |
| `include`           | `[]`                                | Only scan matching files                                                                                                                                                                                                                   |
| `exclude`           | `["**/node_modules/**"]`            | Globs to skip. Tests and stories are real code and are scanned by default; an emitted `.d.ts` with a same-basename source is skipped                                                                                                       |
| `ignoreDirs`        | `node_modules`, `dist`, `build`, `out`, `coverage`, `storybook-static` | Added to the defaults                                                                                                                                                                                       |
| `exts`              | `.ts` `.tsx` `.js` `.jsx`           | File extensions                                                                                                                                                                                                                            |
| `rootMarkers`       | `[".git"]`                          | Files/dirs that mark a repo root                                                                                                                                                                                                           |
| `requireExported`   | `false`                             | Only consider exported entities                                                                                                                                                                                                            |
| `exportPath`        | `reports/entities-catalog.json`     | Where the catalog is read and written. `catalogPath` is the deprecated alias                                                                                                                                                               |
| `catalog`           | `null`                              | An in-memory match list instead of `exportPath`                                                                                                                                                                                            |
| `overviewPath`      | `null`                              | HTML overview path for a `LINT_OVERVIEW=1` run; `false` disables it                                                                                                                                                                        |
| `indexPath`         | `.turbo/md-code/file-index.jsonl`   | The shared file index the per-file parser facts are read from and written to, relative to `root` (or absolute). `off` disables it and parses every file on every run                                                                        |
| `cache`             | `true`                              | Maintain the catalog automatically on every lint (self-catalog). `false` only reads the catalog from disk                                                                                                                                   |
| `warmIndex`         | `true`                              | On a cold index, ask for one detached `scripts/index-warm.mjs` run. `false` never asks                                                                                                                                                      |
| `memoryBudget`      | `512`                               | The heap a run may use, in megabytes. At 80 % of it the facts it holds are flushed to the index, the parse program is dropped, and one line says so on stderr (`entities-uniqueness: flushed at 411 MB of 512 (index, a.ts)`). A budget, never a `--max-old-space-size` argument: the run measures itself against this number whatever the process was started with |
| `knownDuplicates`   | `[]`                                | Accepted duplicates: `[[globA, globB], ...]` pairs of file-set globs whose findings are not reported                                                                                                                                        |
| `maxPairsPerFinding` | `0`                                | How many pairs ONE entity may contribute to the overview page (`0` = no limit). It bounds the PAGE, never the run: what the cap drops is counted and stated in the page's notices (`N pairs not shown: maxPairsPerFinding = 200`)            |

## CLI

```sh
npx md-code-entities-uniqueness [flags]
```

`--roots` is required: there is no default scan set.

| Flag                              | Value type                  | Default                          | What it does                                                                    |
| --------------------------------- | --------------------------- | -------------------------------- | ------------------------------------------------------------------------------- |
| `--roots a:b`                     | colon-separated folder list | — (**required**)                 | Directories to scan                                                             |
| `--out <file>`                    | path                        | `reports/entities-catalog.json`  | Catalog path                                                                    |
| `--repo-root <dir>`               | path                        | auto-detected from the working directory | Repo root; must agree with the config root                              |
| `--check`                         | —                           | —                                | Exit `1` when at least one `error`-tier pair is found                            |
| `--index-only`                    | —                           | —                                | Write this tool's index sections, then stop. The catalog is written only when `--out` is named — a bare warm run leaves nothing behind but the index, and `--files` never writes one |
| `--report [file]`                 | path, optional value        | `reports/entities-similarity.md` | Markdown report of every pair                                                    |
| `--overview [file]`               | path, optional value        | `reports/entities-overview.html` | Self-contained interactive HTML page                                             |
| `--files a.ts:b.ts`               | colon-separated file list   | —                                | Only these files; a partial scan, so no catalog is written                       |
| `--include a.ts:b.ts`             | colon-separated glob list   | —                                | Only scan matching files                                                         |
| `--thresholds error:extract:warn` | three floats                | `0.85:0.50:0.35`                 | Confidence cut-offs                                                              |
| `--require-exported`              | —                           | `false`                          | Only consider exported entities                                                  |
| `--index <file\|off>`             | path or `off`               | `.turbo/md-code/file-index.jsonl` | Shared file index location; `off` parses every file                            |
| `--config <file>`                 | path                        | auto-discovered                  | Read rule options from this file                                                 |
| `--no-config`                     | —                           | —                                | Read no rule options at all                                                      |
| `--log <file>`                    | path                        | —                                | Per-stage JSONL log (see [Stage log](#stage-log))                                |
| `--verbose`                       | —                           | `false`                          | Also list what the filters dropped and the full entity catalog                   |
| `--help`, `-h`                    | —                           | —                                | Print the usage text and exit `0`                                                |

Every path flag resolves against the **repo root** (auto-detected, or `--repo-root`),
including `--report`. The summary line ("scanned N files, M entities, K error pairs") always
goes to **stderr**, so piping the report to a file keeps the console readable.

Typical calls:

```sh
# the summary, the catalog, and a non-zero exit when an error pair exists
npx md-code-entities-uniqueness --roots src --check

# full report plus the interactive page
npx md-code-entities-uniqueness --roots src --report reports/entities.md --overview reports/entities.html

# warm the shared index only (what `pnpm index:warm` calls for the whole workspace)
npx md-code-entities-uniqueness --roots src --index-only

# one explicit thresholds ladder, for trying a stricter identity bar
npx md-code-entities-uniqueness --roots src --thresholds 0.9:0.6:0.4
```

### Exit codes

| Code | Meaning                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------ |
| `0`  | The run finished and (with `--check`) no `error`-tier pair was found                              |
| `1`  | Usage error, unreadable config, missing roots, empty scan, `--check` with error pairs, write failure |

`--check` is the only mode in which findings fail the run — for the CLI. In the editor the
rule reports them as diagnostics and never sets an exit code.

### Configuration discovery

`--config <file>` reads exactly that file (`.js`, `.mjs`, `.cjs`, `.ts`, `.json`). Without it
the CLI walks up from the working directory and, in each directory, tries in order:

1. `md-code-entities-uniqueness.config.js` — a plain options object,
2. `eslint.config.js`, `eslint.config.mjs`, `eslint.config.cjs`, `eslint.config.ts` — the
   `md-code/entities-uniqueness` rule options are lifted out of the flat config,
3. `.eslintrc.{js,cjs,json}` — the legacy shape.

`--no-config` reads none of them. CLI flags override whatever the config supplied.

## Shared file index

Unchanged files are not re-parsed: their entity facts are read from the shared index every
`md-code` tool keeps under `.turbo/md-code/file-index.jsonl` (one section per tool), and only
what changed is parsed and rewritten. A record is stale when the file's mtime or content
hash moved, when the stat stored in the section no longer matches the file (each value
carries its own stamp, taken before the file was read; the record's shared header is not the
test), when the section schema or the tool fingerprint changed (package version, `tsconfig`
resolution, `requireExported`, this package's own code), or — for the canonical side — when
the cross-file input of a record changed.

- **Where it lives**: `.turbo/md-code/file-index.jsonl` under the repo root (`indexPath`, or
  `--index`). Absolute paths are used as given; `off` / `false` disables the index entirely.
- **Cold index**: the rule refuses to build the corpus inside the ESLint server. It reports
  each file once with `indexNotBuilt` — "uniqueness index is not built or is out of date for
  this workspace; run `pnpm index:warm` — this file is not checked until then" — and asks for
  a warm run instead (`warmIndex: true`, one detached child per workspace, lock file
  `.turbo/md-code/index-warm.*.lock`, log `.turbo/md-code/index-warm.log`).
- **Warming it**: `pnpm index:warm` from the repo root (`node scripts/index-warm.mjs`), or
  `--index-only` for this tool alone.
- **Not a source of truth**: a missing file, a broken line, an index written by another
  checkout or a lock held elsewhere silently falls back to parsing, and the tool's results
  never depend on it. `indexPath` does not change what is found; `thresholds`, `weights`,
  `include`/`exclude`, `requireExported` and `roots` do, and they are not part of the cache key.

### Index and memory

The index is not only a cache — it is what lets a run of any size stay inside a fixed
heap. The order is the same for the three `md-code` uniqueness tools:

- **Facts go to the index, one file at a time.** A file is parsed, its entities (or utils,
  or components) are written to its own record in the section, and the file is released
  before the next one is read. The entity's text lives in that record and nowhere else:
  pairs, findings and report rows carry a reference (`file#name`), never a second copy.
- **The parse program is dropped every 500 files.** Releasing a source file gives its text
  back but not the node/checker layer the TypeScript parser keeps per file, and that
  residue — not the entities — is what grew a 10 000-file walk to over a gigabyte.
  `resetProject` (normalizer) throws the whole program away and rebuilds it on the next
  file, which is why the peak stays flat instead of rising with the repository.
- **The budget is a flush trigger.** A run measures itself against `memoryBudget` (the
  heap Node was given, if no budget is configured) after every parsed file. Above 80 % it
  flushes what it has pending, drops the program, and prints one line. The line is the
  event, not a postscript written on the way to the crash.
- **The scored pairs live on disk, not in the rule.** The rule spools every match it
  scores as one JSON line (`match-spool.ts`) into a per-run directory under `os.tmpdir()`
  and keeps only the keys it has already spooled and the page's counters. A run that finds
  100 000 pairs holds 100 000 short keys, not 100 000 pairs. The spool is a sidecar
  because the rule must not write the shared file index: a lint may run several rule
  processes at once, and the index has its own writer. The directory is removed with the
  last write of the run.
- **The page is written piece by piece, and READ piece by piece.** The overview shell
  hands the document over as parts (`renderHtmlParts`): the head, then one escaped piece
  per record, then the prebuilt bundle and the tail, each written straight to the
  descriptor. `findings` and `pairs` in the payload are array-LIKES whose `at(i)` reads
  that record back from the spool (`report/user-report/data/stream.ts`), so the largest
  string alive while a page of any size is written is one record — the same bytes as
  before, one copy fewer. What cannot be streamed is what a page needs in full: the
  entity table every pair is explained against, and the group/folder trees, which hold
  ids, not code.

Nothing here changes what a run finds: the index is a cache, so a warm run and a cold one
produce the same entities, the same pairs, and the same findings, and the tests hold the
two against each other. What changed is only how much of the tree a run has to hold at
once — on a 10 000-file synthetic repository the index-only walk peaks below 512 MB and
finishes under a two-minute budget, where the same walk previously died with
`FATAL ERROR: Ineffective mark-compacts near heap limit`.

The self-catalog keeps the *catalog* fresh the same way: on every lint the rule walks
`roots`, re-parses only the files whose mtime+size changed (per-file cache in
`os.tmpdir()/.md-code-cache/`), and rewrites `exportPath` when the record set changed. The
refresh is capped by a time budget (`budgetMs`); past it the partial catalog is written as-is
and a budget warning is printed — a partial catalog is never remembered as fresh.

## Rule and files

| Question                 | Answer                                                                                                                 |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Rule names               | `md-code/entities-uniqueness` (error tier), `md-code/entities-uniqueness-warn` (warn tier) — ESLint fixes severity per rule |
| What the rule writes     | The catalog at `exportPath`, when it is stale (see self-catalog above). Markdown/HTML are never written by the rule     |
| What the CLI writes      | `--out` catalog, `--report` Markdown, `--overview` HTML, `--log` JSONL, and this tool's sections of the shared index    |
| What the editor shows    | Diagnostics computed from the **buffer**, not the disk: an edit shows its finding before saving, and reverting removes it |
| Cold index in the editor | One `indexNotBuilt` warning per file, plus one background warm request per workspace                                    |
| `"eslint.quiet": true`   | Hides the `warn` tier rule and the `indexNotBuilt` warning; the `error` tier stays visible                              |

Measured on this repository's 3.0.34 ESLint server, warm index: the first validation in a
fresh process costs 6-11 s (~2.3 s of it opening the 582 MB shared index and building the
catalogue), after that 85-260 ms per validation, because the catalogue stays in memory.
_ESLint: Restart ESLint Server_ drops it.

## Outputs

| Flag                | File         | Default                          | What it is                                                               |
| ------------------- | ------------ | -------------------------------- | ------------------------------------------------------------------------ |
| `--out [file]`      | JSON catalog | `reports/entities-catalog.json`  | The catalog the ESLint rule reads. Gitignore it                          |
| `--report [file]`   | Markdown     | `reports/entities-similarity.md` | Every pair with all five signal scores, the clusters and the suggestions |
| `--overview [file]` | HTML         | `reports/entities-overview.html` | One self-contained page                                                  |
| `--log [file]`      | JSONL        | —                                | One line per stage (see below)                                           |

The catalog envelope is `{ generatedAt, root, weights, thresholds, files, entityCount,
entities }`.

### Markdown report

`--report` writes, in order:

- `# Entity similarity report` — the run's numbers,
- `## Error (confidence ≥ error threshold)`,
- `## Extraction candidate — Error (extract ≤ confidence < error)`,
- `## Warning (warn ≤ confidence < extract)`,
- `### Why each one matched` — the five signals and their evidence; a signal with no evidence
  renders as `–`, not `0.00`,
- `## Cross-file copies`,
- `## Filtered out` — what the usage/inheritance/framework-residual filters dropped,
- `## Aliases / inheritance`,
- `## Duplicate trees`,
- `## Shared-entity candidates`,
- `## Refactor suggestions`,
- `## Cataloged entities`,
- `## Not read`.

### HTML overview

`--overview` writes one self-contained page with the same pairs as an interactive report:
tabs **Summary**, **By folder**, **Findings**, plus the link-only **By similarity** and
**Pair** pages. The page's bodies come from `@md-code/sections/report` (and
`@md-code/sections/report/pair-lenses`); if that optional peer is not installed, `--overview`
fails with an install hint instead of writing a blank page.

## Refactor suggestions

Derived from clusters (strong candidates only — `error` + `extract`), not from individual pairs:

- **shared-base** — 3+ entities share 2+ methods → extract a shared base class/interface.
- **shared-type** — 2+ entities overlap only on properties (no shared methods) → extract a
  shared type for the common fields.
- **subset-extraction** — one entity's fields are a strict subset of another's → extract the
  subset into its own type.

## Limitations and known debt

- `--roots` is mandatory for the CLI; there is no "scan the repo" default.
- Records for files that no longer exist are only dropped by a **full** run (`--index-only`
  included). A `--files` run and a `--check` run never write the index, so a stale section can
  survive until the next full run; it is a cache, so nothing is reported wrongly because of it.
- `--index off` is honest but slow: every run parses every file, which is why the index exists.
- `--overview` is parsed but missing from the `--help` usage line — the flag list above is the
  real one.
- The self-catalog refresh is time-budgeted, so the first lint after a large change can compare
  against a partial catalog for one run.

## Stage log

`--log file.jsonl` writes one JSON line per stage, which makes it possible to audit _why_ a
pair got its confidence:

| Stage                                    | Contents                                                                     |
| ---------------------------------------- | ---------------------------------------------------------------------------- |
| `pipeline:start`                         | roots, weights, thresholds, requireExported, ignoredMembers                  |
| `collector:after`                        | files scanned, entities per file                                             |
| `normalizer:before` / `normalizer:after` | entity list before/after framework normalization                             |
| `matcher:before` / `matcher:after`       | per pair: every signal's `score`, `hasEvidence`, and `evidence`              |
| `decision:after`                         | per pair: confidence, tier, contributions, evidencing signals                |
| `filter:before` / `filter:after`         | pairs entering/leaving the filters (usages, inheritance, framework residual) |
| `pipeline:done`                          | totals: entities, duplicate/extract/similar pairs, clusters                  |

## Scripts

Package scripts (`pnpm <script>` from the repo root;
each script runs in the package folder):

| Script                     | Runs                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build`                    | `clean` → `tsc -p tsconfig.json` → `prebuild:report` (bundles the `--overview` page)                                                                                                                                                                                                                                                                                                         |
| `clean`                    | Removes `dist/`                                                                                                                                                                                                                                                                                                                                                                             |
| `prebuild:report`          | `node scripts/build-report-bundle.mjs`                                                                                                                                                                                                                                                                                                                                                      |
| `typecheck`                | `tsc -p tsconfig.json --noEmit`                                                                                                                                                                                                                                                                                                                                                             |
| `test`                     | `vitest run`                                                                                                                                                                                                                                                                                                                                                                                |
| `lint`                     | `eslint .`                                                                                                                                                                                                                                                                                                                                                                                  |
| `format`                   | Prettier `--write` over the package's `ts/tsx/js/jsx/css/json`                                                                                                                                                                                                                                                                                                                              |
| `format:check`             | The same globs with `--check`                                                                                                                                                                                                                                                                                                                                                               |
| `lint:products`            | `ESLINT_BIN="$PWD/node_modules/.bin/eslint"; cd ../.. && NODE_OPTIONS=--max-old-space-size=13312 LINT_OVERVIEW=0 "$ESLINT_BIN" --config packages/follow-architecture/eslint.products.config.mjs packages apps` — the whole workspace linted ONCE with uu/eu/cu/fa registered as ESLint rules, findings in the console. Turbo task `lint:products`; the root `pnpm lint` runs it after the per-package lints |
| `lint:products:overview`   | the same run with `LINT_OVERVIEW=1`: identical console output, and each product also writes its page under `reports/`. Turbo task `lint:products:overview`; the root `pnpm lint:overview` runs it                                                                                                                                                                                            |
| `gen:catalog`              | `node dist/main.js` — regenerate the catalog                                                                                                                                                                                                                                                                                                                                                |
| `overview`                 | `node dist/main.js --overview`                                                                                                                                                                                                                                                                                                                                                              |

Repo-root commands:

| Command              | Runs                                                                                                                                                                                                                                                                                                                                          |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test:packages` | `turbo test --filter=./packages/*` — the test suite of every package                                                                                                                                                                                                                                                                          |
| `pnpm check:all`     | `turbo run build typecheck lint test format:check`                                                                                                                                                                                                                                                                                            |
| `pnpm lint`          | `turbo run lint` (every package's own ESLint, stylelint and tsc) and then `turbo run lint:products --filter=@md-code/follow-architecture` — the four products as ESLint rules over `packages` and `apps`. Findings go to the console; a finding in either phase exits non-zero |
| `pnpm typecheck`     | `turbo run typecheck`                                                                                                                                                                                                                                                                                                                         |
| `pnpm format:check`  | Prettier `--check` over `packages/**/*.{ts,tsx,js,jsx,css,json}`                                                                                                                                                                                                                                                                              |
| `pnpm index:warm`    | `node scripts/index-warm.mjs` — build the shared file index for every product at once (log `.turbo/md-code/index-warm.log`)                                                                                                                                                                                                                   |
| `pnpm lint:overview` | the same two phases with `lint:products:overview` — identical console output, plus `reports/utils-overview.html`, `reports/entities-overview.html`, `reports/component-overview.html` and `reports/architecture-overview.html`                                                                                                               |

## Tests

```sh
pnpm test   # vitest run
pnpm test:packages                                # every package's suite
```

`tests/pipeline.test.ts` exercises extraction, tiers, clustering, suggestions, filters,
thresholds and `ignoredMembers` through `main.run`; `tests/cli.test.ts` drives `main.js`
end-to-end (help, error handling, full report + catalog, threshold override, stage log);
`tests/readme.test.ts` holds this README against the built CLI and rule schema.

## Report layout

`report/` is the reader layer: `cli-report.ts` (the `--report` markdown), `output.ts` (what
the CLI prints) and `user-report/` — the React app the `--overview` flag writes:

```
report/user-report/
  data/            findings → the JSON payload the page renders
  html/shell.ts    the page shell with the prebuilt bundle inlined
  src/routes.ts    the five routes (three tabs, two link-only pages)
  src/ReportPage.tsx  the page shell, from @md-code/sections/report
  src/screens.tsx  one screen per route
  src/vocabulary.tsx  this product's labels and tiers
  src/main.tsx     the app entry
  build/bundle.ts  getBundle(): the prebuilt asset, else an on-the-fly esbuild compile
```

The bundle is written to `dist/report/user-report/build/bundle.prebuilt.js` by
`scripts/build-report-bundle.mjs`.

### Prebuilt overview bundle

The `--overview` page inlines a React app. It is compiled at **package build time**:
`scripts/build-report-bundle.mjs` runs the same esbuild config and writes
`dist/report/user-report/build/bundle.prebuilt.js`, shipped inside `dist/`. The published CLI
therefore never needs `esbuild`, React, `styled-components` or `@md-code/sections` at runtime —
they are `devDependencies`.

Running from source without a build still works: when the asset is missing, `getBundle`
compiles `src/` on the fly and caches it in `os.tmpdir()` (dev fallback). `pnpm build` = `tsc`
followed by `prebuild:report`. Build the workspace with `turbo build` / `pnpm -r run build` so
`@md-code/sections` is compiled before this package bundles its view.

## Version and license

`0.3.2`, [Apache License 2.0](./LICENSE). Source: https://github.com/DrBoria/entities-uniqueness.
