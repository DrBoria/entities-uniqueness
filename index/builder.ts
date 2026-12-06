"use strict";

// ── WHO OWNS THE BUILD, AND IS THAT PROCESS STILL THERE ────────────────────
//
// The index says `building` and the worker writes a heartbeat while it works. A
// waiter must tell a live builder from one whose process died with the index
// still marked `building` — a fact, not a clock: the builder's pid, whether that
// pid is a running process, and the age of its last beat. `builderLivenessMs` is
// a knob, not a limit on the build: a build that is still running keeps writing a
// heartbeat, and a builder whose process is gone is caught at once.

import { DEFAULTS } from "@md-code/entities-uniqueness/config/defaults";

/** One `meta` value of the index database, or null when the key was never written. */
type Meta = (key: string) => string | null;

/** The build the index names: which process owns it, and when it last beat. */
type Builder = { pid: number; heartbeat: number };

/** The `code` of a thrown system error, or "" when it carries none. */
const codeOf = (error: unknown): string =>
	typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";

/** Is this pid a living process? `EPERM` means it exists and belongs to someone else. */
const processAlive = (pid: number): boolean => {
	try {
		process.kill(pid, 0);

		return true;
	} catch (error) {
		return codeOf(error) === "EPERM";
	}
};

/** The builder the index names, or null when no worker ever claimed the build. */
const builderOf = (meta: Meta): Builder | null => {
	const pid = Number(meta("pid") ?? "");
	const heartbeat = Number(meta("heartbeat") ?? "");

	return Number.isInteger(pid) && pid > 0 && Number.isFinite(heartbeat) && heartbeat > 0 ? { pid, heartbeat } : null;
};

/** A build whose process is gone, or whose heartbeat stopped, will never finish. */
const builderAlive = (
	builder: Builder | null,
	livenessMs: number = DEFAULTS.builderLivenessMs,
	now: number = Date.now(),
): boolean => builder !== null && processAlive(builder.pid) && now - builder.heartbeat <= livenessMs;

/** The builder's own claim, written before the first phase: pid, then the beat. */
const claimBuild = (set: (key: string, value: string) => void): void => {
	set("pid", String(process.pid));
	set("heartbeat", String(Date.now()));
};

export { builderAlive, builderOf, claimBuild, codeOf, processAlive, type Builder, type Meta };
