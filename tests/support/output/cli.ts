"use strict";

// TWO RUNS THE SHARED RUNNER CANNOT EXPRESS, started the same way it starts one:
// the real CLI in a child process, `-f json` so the messages are readable.
//
//   * the same folder linted twice (a warm run must still write the page);
//   * a second run of a folder whose page was deleted (nothing else changed).
//
// Nothing here imports the rule: the child is a user's process.

import { spawn } from "node:child_process";

/** One child run: its exit code and both streams. */
type CliRun = { code: number | null; stdout: string; stderr: string };

/** One message of one file, as `-f json` printed it. */
type CliMessage = { ruleId: string | null; message: string; filePath: string };

/** One formatter result: the file, and the messages it holds. */
type CliResult = { filePath: string; messages?: Omit<CliMessage, "filePath">[] };

/** Lint `.` in `cwd` with the config ESLint discovers there. */
const runEslint = (input: { eslintScript: string; cwd: string; timeoutMs?: number }): Promise<CliRun> => {
	const argv = [input.eslintScript, "--no-warn-ignored", "-f", "json", "."];

	return new Promise<CliRun>((resolve, reject) => {
		const child = spawn(process.execPath, argv, {
			cwd: input.cwd,
			stdio: ["ignore", "pipe", "pipe"],
			timeout: input.timeoutMs ?? 900_000,
			killSignal: "SIGKILL",
		});
		let stdout = "";
		let stderr = "";
		child.stdout.setEncoding("utf8");
		child.stderr.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => {
			stdout += chunk;
		});
		child.stderr.on("data", (chunk: string) => {
			stderr += chunk;
		});
		child.on("error", reject);
		child.on("close", (code) => resolve({ code, stdout, stderr }));
	});
};

/** Every message the run printed, each carrying the file it belongs to. */
const messagesOf = (stdout: string): CliMessage[] => {
	try {
		const results = JSON.parse(stdout.trim()) as CliResult[];

		return results.flatMap((result) => (result.messages ?? []).map((message) => ({ ...message, filePath: result.filePath })));
	} catch {
		return [];
	}
};

export { messagesOf, runEslint, type CliMessage, type CliRun };
