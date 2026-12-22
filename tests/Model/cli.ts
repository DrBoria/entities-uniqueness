// The CLI side of the EU page model: it runs one reference sheet through the
// real ESLint CLI (the same path the terminal uses), copies out the HTML the run
// wrote and parses the messages the rule printed, so the page is held against
// the run and never against its own embedded data.

import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
	readSheetExpectation,
	runReferenceSheet,
	writeReferenceConfig,
} from "@md-code/utils/testing/references";
import type { SheetExpectation, SheetMessage, SheetRun } from "@md-code/utils/testing/references";

const PACKAGE_DIR = fileURLToPath(new URL("../..", import.meta.url));
const REFERENCES_DIR = path.join(PACKAGE_DIR, "tests");
const ESLINT_DIR = path.dirname(createRequire(import.meta.url).resolve("eslint/package.json"));

const TEMP_DIRS: string[] = [];

/** Create a fresh `mkdtempSync` folder under `os.tmpdir()`, tracked for the final cleanup. */
const makeTempDir = (prefix: string): string => {
	const dir = mkdtempSync(path.join(tmpdir(), prefix));
	TEMP_DIRS.push(dir);
	return dir;
};

const RULE_ID = "md/entities-uniqueness";
const RULE_NAME = "entities-uniqueness";
const PLUGIN_MODULE = "@md-code/entities-uniqueness";
const PLUGIN_EXPORT = "euPlugin";
const FILES = ["**/*.ts", "**/*.tsx"];
const SETTINGS = {
	memory: { budgetMb: 1024, batchSize: 200 },
	concurrency: { normalizeWorkers: 1, matchWorkers: 1, rescheduleEvery: 20 },
};

const DEFAULT_CONFIG = writeReferenceConfig({
	fileName: "page-eslint-default.cjs",
	pluginModule: PLUGIN_MODULE,
	pluginExport: PLUGIN_EXPORT,
	ruleId: RULE_ID,
	ruleName: RULE_NAME,
	ruleOptions: [{ reportHtmlPath: "report.html" }],
	files: FILES,
	settings: SETTINGS,
});

/** Remove the generated page config and every page temp folder. */
export const cleanupPageRuns = (): void => {
	rmSync(path.dirname(DEFAULT_CONFIG), { recursive: true, force: true });
	for (const dir of TEMP_DIRS.splice(0)) rmSync(dir, { recursive: true, force: true });
};

/** The finding kind a page badge uses. */
export type CliKind = "duplicate" | "group" | "partial";

/** One connection the rule printed in a group message. */
export interface CliConnection {
	readonly anchorPath: string;
	readonly anchorLine: number;
	readonly memberName: string;
	readonly memberPath: string;
	readonly memberLine: number;
}

/** One finding as the CLI message states it. */
export interface CliFinding {
	readonly kind: CliKind;
	readonly messageId: string;
	readonly path: string;
	readonly line: number;
	readonly confidence: number | null;
	readonly severity: "error" | "warning";
	readonly connections: readonly CliConnection[];
	readonly text: string;
}

/** One page run: the CLI run, the temp folder, the HTML copied out and the parsed CLI findings. */
export interface PageRun {
	readonly run: SheetRun;
	readonly workDir: string;
	readonly htmlPath: string;
	readonly messages: readonly SheetMessage[];
	readonly findings: readonly CliFinding[];
}

const KIND_LABEL: Readonly<Record<string, CliKind>> = {
	duplicate: "duplicate",
	groupOfDuplicates: "group",
	duplicatedPart: "partial",
};

/**
 * The one sentence a pair carries everywhere: `` `app` repeats `canon` — score
 * 0.NN (category 0.NN, …) ``, and `repeats a block of` for a part. The rule and
 * the page's console block word a pair identically; the reader of the CLI output
 * is this parser, so the test holds the page against the very sentence.
 */
const SENTENCE = /^`(\S+)` repeats (a block of )?`(\S+)` — score (\d+\.\d+) \(([^)\n]+)\)/;

interface Sentence {
        readonly app: string;
        readonly canon: string;
        readonly score: number;
        readonly categories: readonly string[];
        readonly partial: boolean;
}

const readSentence = (text: string): Sentence => {
        const match = SENTENCE.exec(text);
        if (match === null) throw new Error(`unexpected message: ${text}`);
        const score = Number(match[4]);
        if (!Number.isFinite(score)) throw new Error(`unexpected number in message: ${text}`);

        return {
                app: match[1] ?? "",
                canon: match[3] ?? "",
                score: Number(match[4]),
                categories: (match[5] ?? "").split(", "),
                partial: match[2] !== undefined,
        };
};

/**
 * The sentence of a CLI message alone, without the terminal-only detail tail the
 * rule prints under it. The page console block renders the finding's sentence
 * (`finding.message`), so the page is held against the sentence, not the whole
 * terminal text.
 */
export const sentenceOf = (text: string): string => text.split("\n")[0] ?? "";

const parseGroupConnections = (text: string): readonly CliConnection[] => {
	const lines = text.split("\n");
	if (lines[0] !== "Group of duplicates:") throw new Error(`unexpected group message: ${text}`);
	const paths: { anchorPath: string; memberPath: string }[] = [];
	const items: { memberName: string; memberPath: string; memberLine: number; anchorLine: number }[] = [];
	for (const line of lines.slice(1)) {
		if (line.trim() === "") continue;
		if (line.startsWith("    ")) {
			const body = line.slice(4);
			const marker = body.indexOf("duplicates — ");
			if (marker < 0) throw new Error(`unexpected group line: ${line}`);
			for (const entry of body.slice(marker + "duplicates — ".length).split("; ")) {
				const match = /^(.+?) (\S+):(\d+) ↔ (\S+):(\d+)(?: \(score \d+\.\d+\))?$/.exec(entry.trim());
				if (match === null) throw new Error(`unexpected group item: ${entry}`);
				items.push({
					memberName: match[1] ?? "",
					memberPath: match[2] ?? "",
					memberLine: Number(match[3]),
					anchorLine: Number(match[5]),
				});
			}
			continue;
		}
		const match = /^ {2}(\S+) ↔ (\S+)$/.exec(line);
		if (match === null) throw new Error(`unexpected group line: ${line}`);
		paths.push({ anchorPath: match[1] ?? "", memberPath: match[2] ?? "" });
	}
	if (paths.length !== items.length) throw new Error(`group has ${String(paths.length)} connections and ${String(items.length)} items`);
	return paths.map((connection, index) => {
		const item = items[index];
		if (item === undefined) throw new Error("missing group item");
		return {
			anchorPath: connection.anchorPath,
			anchorLine: item.anchorLine,
			memberName: item.memberName,
			memberPath: connection.memberPath,
			memberLine: item.memberLine,
		};
	});
};

const parseMessage = (message: SheetMessage): CliFinding => {
	const messageId = message.messageId ?? "";
	const kind = KIND_LABEL[messageId];
	if (kind === undefined) throw new Error(`unexpected message id ${messageId}`);
	const severity = message.severity === 1 ? "warning" : "error";
	if (kind === "group") {
		return {
			kind,
			messageId,
			path: message.path,
			line: message.line ?? 0,
			confidence: null,
			severity,
			connections: parseGroupConnections(message.message),
			text: message.message,
		};
	}
	const confidence = readSentence(message.message).score;
	return {
		kind,
		messageId,
		path: message.path,
		line: message.line ?? 0,
		confidence,
		severity,
		connections: [],
		text: message.message,
	};
};

const ensureRun = (run: SheetRun, htmlPath: string): void => {
	if (run.timedOut) throw new Error(`the linter timed out on ${htmlPath}`);
	if (run.stderr !== "") throw new Error(`the rule printed a failure on stderr: ${run.stderr.slice(0, 400)}`);
	if (run.otherRuleMessages !== 0) throw new Error(`${String(run.otherRuleMessages)} messages of other rules were printed`);
	if (run.copiedOut["report.html"] !== htmlPath) throw new Error(`the run wrote no report at ${htmlPath}`);
};

const runOnce = async (input: {
	readonly sheetDir: string;
	readonly configFile: string;
	readonly htmlPath: string;
}): Promise<Omit<PageRun, "workDir">> => {
	const run = await runReferenceSheet({
		sheetDir: input.sheetDir,
		eslintDir: ESLINT_DIR,
		configFile: input.configFile,
		patterns: ["."],
		ruleId: RULE_ID,
		timeoutMs: 120_000,
		copyOut: [{ from: "report.html", to: input.htmlPath }],
	});
	ensureRun(run, input.htmlPath);
	return {
		run,
		htmlPath: input.htmlPath,
		messages: run.messages,
		findings: run.messages.map(parseMessage),
	};
};

/** Run one sheet through the CLI into a fresh temp folder, copy its HTML out and parse the messages. */
export const runPageSheet = async (sheetId: string, options: { readonly htmlName: string }): Promise<PageRun> => {
	const workDir = makeTempDir("md-code-page-");
	try {
		const result = await runOnce({
			sheetDir: path.join(REFERENCES_DIR, sheetId),
			configFile: DEFAULT_CONFIG,
			htmlPath: path.join(workDir, options.htmlName),
		});
		return { ...result, workDir };
	} catch (error) {
		rmSync(workDir, { recursive: true, force: true });
		throw error;
	}
};

/** The sheet expectation as the fixture states it. */
export const readExpected = (sheetId: string): readonly SheetExpectation[] =>
	readSheetExpectation(path.join(REFERENCES_DIR, sheetId));

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const sheetRuleOptions = (sheetDir: string): Record<string, unknown> => {
	const file = path.join(sheetDir, "eslint.config.cjs");
	let loaded: unknown;
	try {
		loaded = createRequire(file)(file);
	} catch {
		return {};
	}
	const configs: readonly unknown[] = Array.isArray(loaded) ? loaded : [loaded];
	for (const config of configs) {
		if (!isRecord(config) || !isRecord(config["rules"])) continue;
		const value = config["rules"][RULE_ID];
		if (Array.isArray(value) && isRecord(value[1])) return value[1];
	}
	return {};
};

/**
 * Run one sheet twice: as the sheet states it, and with the run's one threshold
 * raised above every confidence of the sheet. The sheet copy carries no own
 * config, so the generated config states the same options with that threshold.
 */
export const runThresholdSheet = async (
	sheetId: string,
	options: { readonly baselineHtmlName: string; readonly raisedHtmlName: string; readonly threshold: number },
): Promise<{ readonly baseline: PageRun; readonly raised: PageRun }> => {
	const sheetDir = path.join(REFERENCES_DIR, sheetId);
	const baseline = await runPageSheet(sheetId, { htmlName: options.baselineHtmlName });
	const slug = sheetId.replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase();
	const scratchRoot = makeTempDir("md-code-sheet-");
	const scratchDir = path.join(scratchRoot, "sheet");
	const raisedWorkDir = makeTempDir("md-code-page-");
	let configFile: string | null = null;
	try {
		cpSync(sheetDir, scratchDir, {
			recursive: true,
			filter: (source) => path.dirname(source) !== sheetDir || path.basename(source) !== "eslint.config.cjs",
		});
		const base = sheetRuleOptions(sheetDir);
		configFile = writeReferenceConfig({
			fileName: `page-eslint-threshold-${slug}.cjs`,
			pluginModule: PLUGIN_MODULE,
			pluginExport: PLUGIN_EXPORT,
			ruleId: RULE_ID,
			ruleName: RULE_NAME,
			ruleSeverity: "warn",
			ruleOptions: [{ ...base, reportHtmlPath: "report.html", threshold: options.threshold }],
			files: FILES,
			settings: SETTINGS,
		});
		const raisedResult = await runOnce({
			sheetDir: scratchDir,
			configFile,
			htmlPath: path.join(raisedWorkDir, options.raisedHtmlName),
		});
		return { baseline, raised: { ...raisedResult, workDir: raisedWorkDir } };
	} catch (error) {
		rmSync(raisedWorkDir, { recursive: true, force: true });
		rmSync(baseline.workDir, { recursive: true, force: true });
		throw error;
	} finally {
		rmSync(scratchRoot, { recursive: true, force: true });
		if (configFile !== null) rmSync(path.dirname(configFile), { recursive: true, force: true });
	}
};
