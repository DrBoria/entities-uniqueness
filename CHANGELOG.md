# Changelog

All notable changes to `@md-code/entities-uniqueness` are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.4.0] - 2026-12-23

### Fixed

- Same-named declarations in one file are normalized by occurrence/line, so two
  `const fetchOptions = …` no longer collapse into the first one and compare a record to
  its own clone.
- Foreign/inherited members no longer fabricate the entity's first line as their place;
  report links are oriented to the pair's record order and sorted by line.
- Report `groupId` emits only ids that exist in `data.groups` (no dead group links).

### Changed

- Duplicate verdicts are grouped by class in one pass instead of filtering per class.

## [0.3.8] - 2026-12-22

### Fixed

- Re-released against `@md-code/eslint-plugin` `^0.0.4` so fresh installs receive the
  corrected published manifest (`@md-code/utils` `^0.0.5`, no workspace protocol).

## [0.3.7] - 2026-12-22

### Fixed

- Restored canonical `entitiesFolder` option: pairs are oriented app → canon, inner/outer layers are respected, and folders outside the lint root are scanned.
- Restored `tsconfig` option and made `reportHtmlPath` explicitly opt-in (accepts `false`).
- README rewritten for `euPlugin` + `createEslintPlugin`/`createSagaRule` wiring and current options.
- Shared shell fixes included: ESLint `ConfigArray` scope, default settings and opt-in HTML report (`@md-code/eslint-plugin` `^0.0.3`).

## [0.3.6] - 2026-12-22

### Changed

- Analyzer architecture and report updates.
- `@md-code/components` `^0.0.5`, `@md-code/utils` `^0.0.5`, new `@md-code/eslint-plugin` `^0.0.2` dependency; peer `@md-code/sections` `^0.0.6`.

## [0.3.5] - 2026-12-06

### Changed

- Peer range `eslint` `>=8.40.0` → `>=9.30.0`: ESLint reads the canon folders for this rule, so a consumer config that uses flat-config `basePath` needs `@eslint/config-array` 0.21, i.e. ESLint 9.30 — older versions reject the key with `Unexpected key "basePath" found`.

## [0.3.4] - 2026-11-30

### Fixed

- `exportPath` may name a folder: an existing directory, or a value with a trailing separator, means the catalog file inside it (`entities-catalog.json`) — before, such a value was taken for the file itself and the catalog landed in the repository's root `reports/`.
- Built against `@md-code/utils` `^0.0.4`: the fingerprint no longer depends on the drive-letter case (`C:` vs `c:`) the tool was started from.

## [0.3.3] - 2026-11-29

### Changed

- `@md-code/utils` `^0.0.3` (the Windows `EPERM` fix in the file index), `@md-code/sections` `^0.0.4`.
## [0.3.2] - 2026-11-29

### Added

- Evidence mass: a finding carries the weight it matched on, and the report's column-merge law
  groups rows by that evidence instead of by kind name.
- Report filters and pagination; the summary and the tables stay in sync with the active filter.
- Index record values are stamped with the stat of the content they were computed from
  (mtime, size, hash), so a value written by an older run is re-parsed once.

### Changed

- The report UI is now a section from `@md-code/sections` and its atoms are components from
  `@md-code/components`: this package keeps the data payload, the routes and the vocabulary.
- Report screens render on the design system's components; one `zIndex` contract, the CSS laws
  moved into `architecture.yaml`.
- Import specifiers no longer carry the `.js` extension.
- The README is written as a standalone npm module (`pnpm add -D`) and is tested against the
  built package.
- Performance: the entity comparison is O(n²) instead of O(n³); memoized catalog, per-file caches.

### Fixed

- Per-name hover narrowing; values whose text differs are unique (browser-verified).

## [0.3.0] - 2026-11-24

### Changed

- `collectFiles` now skips emitted `.d.ts` siblings, so generated declaration
  files are no longer scanned as duplicate entities.
- Report theme, tokens and palette are now sourced from the shared internal
  `@md-code/report-shared` module.
