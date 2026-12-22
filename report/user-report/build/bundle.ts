"use strict";

// The React report bundle.
//
// `scripts/build-report-bundle.mjs` compiles `src/` with esbuild at PACKAGE
// BUILD time and writes the minified IIFE into the package's build folder.
// This module reads that asset and nothing else: a published package needs
// neither esbuild nor React at runtime, and nothing is compiled, cached or
// written here. When the asset is missing `getBundle` throws one sentence.

import * as path from "node:path";

import { readSource } from "@md-code/utils/fs";

/** The layout of the package's report tree (relative to the package root). */
const BUNDLE_LAYOUT = Object.freeze({
	dist: "dist",
	report: "report",
	userReport: "user-report",
	build: "build",
	source: "src",
});

/** The build script that emits the prebuilt bundle. */
const BUNDLE_BUILD_SCRIPT = "scripts/build-report-bundle.mjs";

/** The prebuilt asset file name. */
const BUNDLE_FILE = "bundle.prebuilt.js";

// The prebuilt asset, relative to the package root.
const ASSET_FILE = path.join(
	BUNDLE_LAYOUT.dist,
	BUNDLE_LAYOUT.report,
	BUNDLE_LAYOUT.userReport,
	BUNDLE_LAYOUT.build,
	BUNDLE_FILE,
);

// When this module runs from the compiled dist/ tree, __dirname is
// dist/report/user-report/build (four levels below the package root); from
// source it is report/user-report/build (three levels).
const candidateRoots = [path.resolve(__dirname, "..", "..", "..", ".."), path.resolve(__dirname, "..", "..", "..")];

// The prebuilt asset: beside this module in the compiled tree, or under the
// package's dist/ for either root layout.
const PREBUILT_CANDIDATES = [
	path.join(__dirname, BUNDLE_FILE),
	...candidateRoots.map((root) => path.join(root, ASSET_FILE)),
];

/** The published bundle: a string read from disk, or null when no build ran. */
const readPrebuiltBundle = (): string | null => {
	for (const file of PREBUILT_CANDIDATES) {
		const source = readSource(file);
		if (source !== null) return source.text;
	}

	return null;
};

let memoryCache: string | null = null;

/**
 * The bundle, read once per process. A missing asset is a sentence the report
 * can print — the page is the only thing that needs it.
 */
const getBundle = (): string => {
	if (memoryCache === null) {
		const prebuilt = readPrebuiltBundle();
		if (prebuilt === null) {
			throw new Error(
				`the report bundle is missing (expected ${PREBUILT_CANDIDATES.join(" or ")}); run ${BUNDLE_BUILD_SCRIPT}`,
			);
		}
		memoryCache = prebuilt;
	}

	return memoryCache;
};

export { getBundle, readPrebuiltBundle, BUNDLE_BUILD_SCRIPT, BUNDLE_LAYOUT };
