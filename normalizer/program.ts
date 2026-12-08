"use strict";

// THE PROGRAM, AND THE LIFETIME OF ONE COMPONENT.
//
// A type is a question about the WHOLE project: `getType()` on an imported value answers
// `any` when the program cannot resolve that file, and an unknown type makes two shapes
// look identical. One project per tsconfig, a component added before its first file and
// dropped after it — or, if too large, after a portion cut at a depth level.

import { readFileSync } from "node:fs";
import * as path from "node:path";

import { withAliases } from "@md-code/utils/import-graph";
import type { ImportAlias } from "@md-code/utils/import-graph";

import { Project, ts, type SourceFile } from "ts-morph";

import { DEFAULTS } from "@md-code/entities-uniqueness/config/defaults";

/** A file of a component: where it is, and how far it sits from the leaves. */
export type ComponentFile = { path: string; depth: number };

/** One island of the import graph, leaves first — what `store.componentsOf` answers. */
export type Component = { id: string; files: ComponentFile[] };

export type ComponentPlan = {
	batchFiles?: number;
	minBatchFiles?: number;
	budgetMb?: number;
	release?: (file: string) => void;
	reset?: () => void;
};

let project: Project | null = null;
let projectConfig: string | null | undefined;
let explicitConfig: string | null = null;
let aliasList: readonly ImportAlias[] = [];
// The root the alias locations are spelled against: the explicit config's folder, or the process directory.
let aliasRoot = process.cwd();
const fileCache = new Map<string, SourceFile>();
const ambientCache = new Map<string, string[]>();

// The file's OWN tree first: a monorepo keeps a tsconfig per package, and the nearest one
// describes this file; the explicit path is the fallback for a config kept elsewhere.
const configFor = (file: string): string | null => ts.findConfigFile(path.dirname(file), ts.sys.fileExists) || explicitConfig;

const setTsConfig = (configPath: string | null | undefined, aliases: readonly ImportAlias[] = [], root: string = aliasRoot): void => {
	const next = configPath ? path.resolve(configPath) : null;
	const sameAliases = JSON.stringify(aliases) === JSON.stringify(aliasList) && root === aliasRoot;
	if (next === explicitConfig && sameAliases) return;
	explicitConfig = next;
	aliasList = aliases;
	aliasRoot = root;
	resetProject();
};
// FORGET THE PROGRAM: the project caches every source file, node and checker answer, and
// it is the size of the repository (10 000 files held ~660 MB with every file removed).
const resetProject = (): void => {
	project = null;
	projectConfig = undefined;
	fileCache.clear();
	ambientCache.clear();
};

// The DECLARATION files a tsconfig pulls in: `skipAddingFilesFromTsConfig` leaves the
// program without roots, so an ambient `.d.ts` would be missing. `.d.ts` only.
const ambientFilesOf = (config: string): string[] => {
	const known = ambientCache.get(config);
	if (known !== undefined) return known;
	let files: string[] = [];
	try {
		const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, {
			...ts.sys,
			onUnRecoverableConfigFileDiagnostic: () => {},
		});
		files = (parsed ? parsed.fileNames : []).filter((name) => name.endsWith(".d.ts"));
	} catch {
		// A config ts-morph can read but `ts` cannot is not worth a crash.
		files = [];
	}
	ambientCache.set(config, files);

	return files;
};

// Adding every file of the tsconfig spent ~1 s before the first question; module
// resolution still loads imports on demand from the same config.
const programFor = (config: string | null): Project => {
	if (project !== null && config === projectConfig) return project;
	projectConfig = config;
	// No tsconfig: the aliases are the only paths the program has; with a config, the config is the answer.
	project =
		config === null
			? new Project({ compilerOptions: withAliases({ allowJs: true, jsx: ts.JsxEmit.Preserve }, aliasList, aliasRoot) as ts.CompilerOptions })
			: new Project({ tsConfigFilePath: config, skipAddingFilesFromTsConfig: true, skipFileDependencyResolution: true });
	if (config !== null) {
		for (const ambient of ambientFilesOf(config)) project.addSourceFileAtPathIfExists(ambient);
	}
	fileCache.clear();

	return project;
};

// The disk copy, or the editor's live buffer — on the SAME program, so the rest resolves.
const sourceFor = (file: string, text?: string): { sourceFile: SourceFile; text: string } => {
	const program = programFor(configFor(file));
	let sourceFile = fileCache.get(file);
	let body = text;
	if (body !== undefined) {
		if (!sourceFile || sourceFile.getFullText() !== body) sourceFile = program.createSourceFile(file, body, { overwrite: true });
	} else {
		body = readFileSync(file, "utf8");
		if (!sourceFile) sourceFile = program.getSourceFile(file) ?? program.addSourceFileAtPath(file);
		// ts-morph hands back the SourceFile it first read, so a long-lived process (the
		// ESLint server) would keep parsing the old text; a saved edit never reaches it.
		else if (sourceFile.getFullText() !== body) sourceFile.refreshFromFileSystemSync();
	}
	fileCache.set(file, sourceFile);

	return { sourceFile, text: body };
};

// LETTING A FILE GO: every parsed file stays in the program as an AST and a checker unit
// (1.2 GB on 10 000 files). Dropping it after its entities are taken is safe — module
// resolution reads from disk on demand.
const releaseFile = (file: string): boolean => {
	if (project === null) return false;
	const cached = fileCache.get(file);
	fileCache.delete(file);
	const source = cached ?? project.getSourceFile(file);
	if (!source) return false;
	try {
		project.removeSourceFile(source);

		return true;
	} catch {
		return false;
	}
};

const heapMb = (): number => process.memoryUsage().heapUsed / (1024 * 1024);

// One depth level imports only the level below, so a level may be released together.
const levelsOf = (files: readonly ComponentFile[]): ComponentFile[][] => {
	const levels: ComponentFile[][] = [];
	for (const file of files) {
		const last = levels[levels.length - 1];
		if (last !== undefined && last[0] !== undefined && last[0].depth === file.depth) last.push(file);
		else levels.push([file]);
	}

	return levels;
};

const addFiles = (files: readonly ComponentFile[]): void => {
	for (const file of files) programFor(configFor(file.path)).addSourceFileAtPathIfExists(file.path);
};

/**
 * Parse one component leaves-first with all of it in the program, then drop the program.
 * Over `batchFiles` it runs in portions cut at a depth level; a portion leaving the heap
 * over `budgetMb` halves the next, and two in a row drop the program.
 */
const withComponent = (component: Component, extract: (file: string) => void, plan: ComponentPlan = {}): void => {
	const batch = Math.max(1, plan.batchFiles ?? DEFAULTS.program.batchFiles);
	const min = Math.max(1, plan.minBatchFiles ?? DEFAULTS.program.minBatchFiles);
	const budgetMb = plan.budgetMb ?? DEFAULTS.memory.budgetMb;
	const release = plan.release ?? releaseFile;
	const reset = plan.reset ?? resetProject;
	if (component.files.length <= batch) {
		addFiles(component.files);
		for (const file of component.files) extract(file.path);
		reset();
		return;
	}
	const levels = levelsOf(component.files);
	let size = batch;
	let shrinks = 0;
	let level = 0;
	let offset = 0;
	while (level < levels.length) {
		const portion: ComponentFile[] = [];
		while (level < levels.length && portion.length < size) {
			const current = levels[level] ?? [];
			const take = Math.min(current.length - offset, size - portion.length);
			portion.push(...current.slice(offset, offset + take));
			offset += take;
			if (offset >= current.length) {
				level += 1;
				offset = 0;
			}
			// A portion ends on a level boundary; an oversized level is cut inside.
			if (offset !== 0) break;
		}
		addFiles(portion);
		for (const file of portion) extract(file.path);
		for (const file of portion) release(file.path);
		if (heapMb() < budgetMb) continue;
		size = Math.max(min, Math.floor(size / 2));
		shrinks += 1;
		if (shrinks >= 2) {
			reset();
			shrinks = 0;
			size = batch;
		}
	}
	reset();
};

export { configFor, releaseFile, resetProject, setTsConfig, sourceFor, withComponent };
