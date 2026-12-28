// The UI tests' local stack and data. `test:ui` runs this file, which sets up
// the database and then runs Playwright; the config and tests import the rest.
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	resolveWorktreePort,
	testDbUrl,
} from "@questlog/core/db/test-db-url.ts";
import {
	createAccessToken,
	createTestDb,
} from "@questlog/core/db/test-helpers.ts";
import { campaignService } from "@questlog/core/services/campaign.service.ts";
import { sourceService } from "@questlog/core/services/source.service.ts";

// Its own database, recreated on every run: the API processes any pending source
// at startup, which would call Voyage if another suite had left one behind.
const DB_NAME = "questlog_test_web";
const REPO_ROOT = resolve(
	fileURLToPath(new URL(".", import.meta.url)),
	"../../..",
);

export const databaseUrl = testDbUrl(DB_NAME, REPO_ROOT);
const dbPort = Number(new URL(databaseUrl).port);
const isCloud = process.env.CLAUDE_CODE_REMOTE === "true";
// Offsets from the worktree's own port, so lanes never share a server. In a
// cloud session every lane's database port is the same, so not from that one.
const laneBase = resolveWorktreePort(REPO_ROOT) ?? dbPort;
export const apiPort = laneBase + 10_000;
export const webPort = laneBase + 12_000;
export const apiUrl = `http://localhost:${apiPort}`;
export const webUrl = `http://localhost:${webPort}`;

// Made up per run. The first process to import this sets it; its children inherit it.
process.env.QUESTLOG_UI_PASSPHRASE ??= randomUUID();
export const passphrase = process.env.QUESTLOG_UI_PASSPHRASE;

const SOURCE_TITLES = ["Ashfall primer.md", "Session zero notes"];

export async function seed() {
	process.env.DATABASE_URL = databaseUrl;
	const { db, close } = createTestDb();
	try {
		const campaign = await campaignService.create(db, {
			name: "UI test campaign",
			theme: "fantasy",
		});
		for (const name of SOURCE_TITLES) {
			const source = await sourceService.create(db, {
				campaignId: campaign.id,
				name,
				type: "markdown",
				sizeBytes: 2048,
				hash: null,
			});
			await sourceService.updateStatus(db, source.id, "done");
		}
		return {
			campaignId: campaign.id,
			titles: SOURCE_TITLES,
			accessToken: await createAccessToken(db),
		};
	} finally {
		await close();
	}
}

// Runs `run` while holding a lock that refuses a second test run here. Postgres
// frees it if this process dies, so a crash leaves nothing behind.
// Why: Docs/implementation-notes.d/T-230.md
async function withRunLock(dbName: string, run: () => Promise<void>) {
	// The server's own database: the test one is dropped during the run.
	process.env.DATABASE_URL = new URL("/questlog", databaseUrl).href;
	const { client, close } = createTestDb();
	try {
		// A transaction, so the client's idle timeout can't close the connection.
		await client.begin(async (sql) => {
			// Keyed by name, so worktrees sharing a cloud Postgres don't block each other.
			const [lock] = await sql.unsafe(
				"select pg_try_advisory_xact_lock(hashtext($1)) as held",
				[dbName],
			);
			if (!lock?.held) {
				console.error(
					"A UI test run is already under way in this worktree. Wait for it to end, or stop it.",
				);
				process.exitCode = 1;
				return;
			}
			await run();
		});
	} finally {
		await close();
	}
}

// Not execFileSync: tsx kills a process that is too busy to answer Ctrl-C, which
// would free the lock while Playwright was still stopping its servers.
function playwrightTest(cwd: string, args: string[]) {
	const child = spawn("./node_modules/.bin/playwright", ["test", ...args], {
		cwd,
		stdio: "inherit",
	});
	// Always SIGINT: the pnpm above sends SIGTERM as it exits, which Playwright
	// dies of at once. It ignores a repeated SIGINT for a second.
	const stop = () => child.kill("SIGINT");
	process.on("SIGINT", stop).on("SIGTERM", stop);
	return new Promise<number>((done, fail) => {
		child.on("error", fail).on("exit", (code) => done(code ?? 1));
	}).finally(() => process.off("SIGINT", stop).off("SIGTERM", stop));
}

async function runUiTests(testArgs: string[]) {
	const env: NodeJS.ProcessEnv = {
		...process.env,
		DATABASE_URL: databaseUrl,
		QUESTLOG_PG_PORT: String(dbPort),
		// The same project name session-db-local.sh gives a worktree's container.
		...(resolveWorktreePort(REPO_ROOT) !== null && {
			COMPOSE_PROJECT_NAME: `questlog-${basename(REPO_ROOT).toLowerCase()}`,
		}),
	};
	const run = (command: string, args: string[], cwd = REPO_ROOT) =>
		execFileSync(command, args, { cwd, env, stdio: "inherit" });
	const inPostgres = (...args: string[]) =>
		run("docker", ["compose", "exec", "-T", "postgres", ...args]);

	// A cloud session has no Docker: its Postgres is already running natively.
	// The lock needs the server up; a run already under way is unaffected.
	if (!isCloud) {
		run("docker", ["compose", "up", "-d"]);
		// Over TCP: the image's first-boot server answers on the socket only.
		inPostgres(
			"sh",
			"-c",
			"for i in $(seq 60); do pg_isready -h localhost -U questlog && exit 0; sleep 1; done; exit 1",
		);
	}
	// The URL's name, which in a cloud worktree carries the lane's suffix.
	const dbName = new URL(databaseUrl).pathname.slice(1);
	await withRunLock(dbName, async () => {
		for (const statement of [
			// No WITH (FORCE): an API left over from a killed run holds connections,
			// so this stops instead of dropping the database under it.
			`DROP DATABASE IF EXISTS ${dbName}`,
			`CREATE DATABASE ${dbName}`,
		]) {
			const args = ["-U", "questlog", "-d", "questlog", "-c", statement];
			if (isCloud) {
				env.PGPASSWORD = "questlog";
				run("psql", ["-h", "localhost", "-p", String(dbPort), ...args]);
			} else {
				inPostgres("psql", ...args);
			}
		}
		run("pnpm", ["--filter", "@questlog/server", "db:migrate"]);

		const webDir = resolve(REPO_ROOT, "apps/web");
		run("pnpm", ["exec", "playwright", "install", "chromium"], webDir);
		process.exitCode = await playwrightTest(webDir, testArgs);
	});
}

if (process.argv[1]?.endsWith("seed.ts")) {
	const args = process.argv.slice(2);
	// pnpm passes on the `--` that separates a script's extra arguments.
	runUiTests(args[0] === "--" ? args.slice(1) : args).catch((error) => {
		console.error(error);
		process.exit(1);
	});
}
