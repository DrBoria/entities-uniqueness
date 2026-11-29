// The package's ORDINARY rule set. `base.js` is the repo's standard rules
// (eslint:recommended + both typescript-eslint recommended sets, security,
// `any`/`as unknown`/suppression bans); it is required from the published
// `@md-code/config` devDependency, so a standalone repository has no `../eslint`
// to require by path.
//
// The three uniqueness products ARE wired here (below): that is what makes them
// work in an editor, where no whole-workspace pass runs. They stay cheap per
// package because each rule builds its catalogue ONCE per process (from the
// shared file index when it is warm) and writes it to a package-private path —
// the repo-wide `reports/*-catalog.json` artifacts still come from the one
// full-repo products pass. The architecture rule is NOT wired here: it builds a
// repo-wide ts-morph state per process, i.e. one full scan per package.
const { base: baseConfig, products: productsConfig } = require("@md-code/config/eslint");
const path = require("node:path");
	// The scan scope of the repository this package lives in comes from the ONE place
	// it is stated — the root `eslint.config.cjs` — so `eslint .` here skips exactly
	// what a repo-wide run skips. Never a copy.
	const repositoryConfig = require(path.resolve(__dirname, "..", "..", "eslint.config.cjs"));
// The parser comes from the shared config (`base`): this package has no
// `@typescript-eslint/parser` of its own to resolve.

// `tests/**` is ignored ENTIRELY, matching the follow-architecture engine's own
// `eslint.config.mjs` (FA precedent). The `tests/duplicates/` and
// `tests/NOT_duplicates/` folders are FIXTURES — deliberately messy /
// deliberately-identical sample code the scanners READ as input — and the
// `*.test.ts` files load the CJS `dist/` through `createRequire`, like FA's. The
// tests RUN via vitest; they are not package source, so they are not linted.
module.exports = [
	{
		// `package-metadata.d.ts` is the type stub that keeps `package.json` out of the tsconfig program.
		ignores: ["dist/**", "node_modules/**", "reports/**", "tests/**", "package-metadata.d.ts"],
	},
	...baseConfig,
	{
		// Type information comes from BOTH projects: `tsconfig.json` is the build
		// project and `tsconfig.eslint.json` adds what the build excludes (the
		// `report/user-report/src` UI and `vitest.config.ts`), so no linted file is
		// "not included by any tsconfig".
		files: ["**/*.ts", "**/*.tsx"],
		languageOptions: {
			parserOptions: {
				project: ["./tsconfig.json", "./tsconfig.eslint.json"],
				tsconfigRootDir: __dirname,
			},
		},
	},
	// The uniqueness rules anchor their root on the nearest `.git` above the linted
	// file — and this package is a repository of its own, so that would be THIS
	// folder, not the monorepo whose `.turbo/md-code/file-index.jsonl` they read. The
	// monorepo root is therefore stated here, in the package's ESLint config: two
	// levels above this file.
	// The repository scope, from the root config.
	{ ignores: repositoryConfig.ignores },
	...productsConfig.configure({ root: path.resolve(__dirname, "..", "..") }),
];
