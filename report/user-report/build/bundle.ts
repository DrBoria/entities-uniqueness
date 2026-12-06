"use strict";

// The React overview bundle.
//
// `scripts/build-report-bundle.mjs` compiles `src/` with esbuild at PACKAGE BUILD
// time and writes the minified IIFE into the package's dist report folder. This
// module reads that asset and nothing else: a published package needs neither
// esbuild nor React at runtime, and nothing is compiled or cached here.
//
// The FILE NAME is an option (`bundleFile`, from `config/defaults.ts`); only the
// FOLDERS around it are this package's own layout (`BUNDLE_LAYOUT`). The sentence
// a missing asset prints names the script that writes it (`BUNDLE_BUILD_SCRIPT`).
//
// When the asset is missing, `getBundle` throws one sentence; `report/write.ts`
// prints it on stderr and the page is "not written" — never a silent fallback and
// never a write outside the requested artifact.
//
// Required LAZILY from `./html/shell.js`: loading the ESLint rule must never pull
// in a bundle read.

import * as fs from "node:fs";
import * as path from "node:path";

import { DEFAULTS } from "@md-code/entities-uniqueness/config/defaults";
import { BUNDLE_BUILD_SCRIPT, BUNDLE_LAYOUT } from "@md-code/entities-uniqueness/constants";

// The React source lives at report/user-report/src. When this module runs from the
// compiled dist/ tree, __dirname is dist/report/user-report/build (four levels
// below the package root); from source it is report/user-report/build (three
// levels). Try both so the asset is found in either layout.
const candidateRoots = [path.resolve(__dirname, "..", "..", "..", ".."), path.resolve(__dirname, "..", "..", "..")];
const SOURCE_DIR = [BUNDLE_LAYOUT.report, BUNDLE_LAYOUT.userReport, BUNDLE_LAYOUT.source];
const PKG_ROOT = candidateRoots.find((root) => fs.existsSync(path.join(root, ...SOURCE_DIR))) ?? candidateRoots[0];

// The prebuilt asset: beside this module in the compiled tree, or in the package's
// dist/ when running from source — the same folder chain, joined once.
const DIST_DIR = [BUNDLE_LAYOUT.dist, BUNDLE_LAYOUT.report, BUNDLE_LAYOUT.userReport, BUNDLE_LAYOUT.build];
const candidatesOf = (bundleFile: string): readonly string[] => [
	path.join(__dirname, bundleFile),
	path.join(PKG_ROOT, ...DIST_DIR, bundleFile),
];

/** The published bundle: a string read from disk, or null when no build ran. */
const readPrebuiltBundle = (bundleFile: string = DEFAULTS.bundleFile): string | null => {
	for (const file of candidatesOf(bundleFile)) {
		try {
			return fs.readFileSync(file, "utf8");
		} catch {
			// Try the next layout.
		}
	}

	return null;
};

let memoryCache: string | null = null;
let memoryFile: string | null = null;

/**
 * The bundle, read once per process per file name. A missing asset is a sentence
 * the report can print — the page is the only thing that needs it.
 */
const getBundle = (bundleFile: string = DEFAULTS.bundleFile): string => {
	if (memoryCache === null || memoryFile !== bundleFile) {
		const prebuilt = readPrebuiltBundle(bundleFile);
		if (prebuilt === null) {
			throw new Error(`the overview bundle is missing (expected ${candidatesOf(bundleFile).join(" or ")}); run ${BUNDLE_BUILD_SCRIPT}`);
		}
		memoryCache = prebuilt;
		memoryFile = bundleFile;
	}

	return memoryCache;
};

export { getBundle, readPrebuiltBundle };
