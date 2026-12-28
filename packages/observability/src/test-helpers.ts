import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const tsx = fileURLToPath(new URL("../node_modules/.bin/tsx", import.meta.url));

/**
 * Runs a script from `src/` in a child process whose repo root is a temporary
 * folder holding `dotenvFile` as its `.env` (none when omitted), with
 * OBSERVABILITY_DATABASE_URL removed from the environment.
 */
export function runScriptInTempRepo(
	script: string,
	args: string[],
	dotenvFile?: string,
) {
	const root = mkdtempSync(join(tmpdir(), "questlog-dotenv-"));
	try {
		const cwd = join(root, "packages", "observability");
		mkdirSync(cwd, { recursive: true });
		if (dotenvFile !== undefined) {
			writeFileSync(join(root, ".env"), dotenvFile);
		}
		const { OBSERVABILITY_DATABASE_URL: _, ...env } = process.env;
		return spawnSync(
			tsx,
			[fileURLToPath(new URL(script, import.meta.url)), ...args],
			{ cwd, env, encoding: "utf-8" },
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}
