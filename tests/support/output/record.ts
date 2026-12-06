"use strict";

// THE STORED INDEX, READ FROM THE OUTSIDE: the version a package states, the
// fingerprint a run stored, a forged record version in it, and the progress line
// a run printed. Nothing here imports the rule — the index file and stderr are
// what a user of the tool can see, so an assertion built on them is black-box.

import { readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/** The index file a run wrote: `<run>/node_modules/.cache/md-code/<tool>/<file>`. */
const indexFileOf = (runDir: string, tool: string, file: string): string =>
	path.join(runDir, "node_modules/.cache/md-code", tool, file);

/** The version this package states about itself — the fingerprint's first word. */
const versionOf = (packageDir: string): string => {
	const manifest: unknown = JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8"));
	const version = typeof manifest === "object" && manifest !== null ? Reflect.get(manifest, "version") : undefined;

	return typeof version === "string" ? version : "";
};

/** The `meta.fingerprint` the index stores, read without touching the build. */
const fingerprintIn = (indexFile: string): string => {
	const db = new DatabaseSync(indexFile, { readOnly: true });
	try {
		const row = db.prepare("SELECT value FROM meta WHERE key = 'fingerprint'").get();

		return String(row?.value ?? "");
	} finally {
		db.close();
	}
};

/** Rewrite the stored fingerprint's record-version field: `<version>:<record>:…`. */
const forgeRecordVersion = (indexFile: string, recordVersion: string): void => {
	const fields = fingerprintIn(indexFile).split(":");
	fields[1] = recordVersion;
	const db = new DatabaseSync(indexFile);
	try {
		db.prepare("UPDATE meta SET value = ? WHERE key = 'fingerprint'").run(fields.join(":"));
	} finally {
		db.close();
	}
};

export { fingerprintIn, forgeRecordVersion, indexFileOf, versionOf };
