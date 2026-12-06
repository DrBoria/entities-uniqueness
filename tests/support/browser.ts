"use strict";

// ── ONE HEADLESS BROWSER FOR THIS TOOL'S PAGE TESTS ─────────────────────────
//
// A page test needs a browser the machine actually has. `playwright install` is
// never run here, so the bundled build is usually absent; the headless shell the
// playwright cache does hold is enough for a report page of static HTML.
// `MD_CODE_CHROMIUM` overrides both.

import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { chromium } from "playwright";
import type { Browser } from "playwright";

/** The newest headless shell of the playwright cache, when the cache holds one. */
const cachedShell = (): string | undefined => {
	const root = join(homedir(), ".cache", "ms-playwright");
	try {
		const builds = readdirSync(root)
			.filter((name) => name.startsWith("chromium_headless_shell-"))
			.sort();
		const last = builds[builds.length - 1];
		if (last === undefined) return undefined;
		const binary = join(root, last, "chrome-headless-shell-linux64", "chrome-headless-shell");

		return existsSync(binary) ? binary : undefined;
	} catch {
		return undefined;
	}
};

/** The chromium binary to launch, or undefined to let playwright pick its default. */
const browserPath = (): string | undefined => {
	if (process.env.MD_CODE_CHROMIUM !== undefined && process.env.MD_CODE_CHROMIUM !== "") {
		return process.env.MD_CODE_CHROMIUM;
	}
	const shell = cachedShell();
	if (shell !== undefined) return shell;
	const bundled = chromium.executablePath();

	return existsSync(bundled) ? bundled : undefined;
};

/** Launch one headless chromium: the cached shell when the machine has one. */
export const launchBrowser = async (): Promise<Browser> => {
	const executablePath = browserPath();

	return chromium.launch(executablePath === undefined ? { headless: true } : { headless: true, executablePath });
};
