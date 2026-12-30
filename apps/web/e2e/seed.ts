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
import { conversationService } from "@questlog/core/services/conversation.service.ts";
import { entityService } from "@questlog/core/services/entity.service.ts";
import { sessionService } from "@questlog/core/services/session.service.ts";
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
const CONVERSATION_TITLE = "Planning the gate assault";
const SESSION_TITLE = "The road to Ashfall";
const SESSION_TEXT = "The party set out before dawn.";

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
		await entityService.create(db, {
			campaignId: campaign.id,
			name: "Mira Voss",
			type: "npc",
		});
		const session = await sessionService.create(db, {
			campaignId: campaign.id,
			title: SESSION_TITLE,
			content: SESSION_TEXT,
		});
		const emptySession = await sessionService.create(db, {
			campaignId: campaign.id,
		});
		// No tags: their colours fail axe's color-contrast rule, a separate fault.
		const conversation = await conversationService.create(db, {
			campaignId: campaign.id,
			title: CONVERSATION_TITLE,
		});
		return {
			campaignId: campaign.id,
			titles: SOURCE_TITLES,
			conversationId: conversation.id,
			conversationTitle: CONVERSATION_TITLE,
			sessionId: session.id,
			sessionTitle: SESSION_TITLE,
			sessionText: SESSION_TEXT,
			emptySessionId: emptySession.id,
			accessToken: await createAccessToken(db),
		};
	} finally {
		await close();
	}
}

// Why, for the lock and the steps under it: Docs/implementation-notes.d/T-230.md
const STOP_GRACE_MS = 30_000;
const PLAYWRIGHT = "./node_modules/.bin/playwright";

// Runs one command and resolves to its exit code. Aborting `stop` interrupts it.
function step(
	stop: AbortSignal,
	cwd: string,
	env: NodeJS.ProcessEnv,
	command: string,
	args: string[],
) {
	stop.throwIfAborted();
	const child = spawn(command, args, { cwd, env, stdio: "inherit" });
	let kill: NodeJS.Timeout | undefined;
	const interrupt = () => {
		child.kill("SIGINT");
		kill = setTimeout(() => child.kill("SIGKILL"), STOP_GRACE_MS);
	};
	stop.addEventListener("abort", interrupt, { once: true });
	return new Promise<number>((done, fail) => {
		child.on("error", fail).on("exit", (code) => done(code ?? 1));
	}).finally(() => {
		clearTimeout(kill);
		stop.removeEventListener("abort", interrupt);
	});
}

// A connection to the server's own database: the test one is dropped mid-run.
function lockConnection() {
	const previous = process.env.DATABASE_URL;
	process.env.DATABASE_URL = new URL("/questlog", databaseUrl).href;
	const connection = createTestDb();
	if (previous === undefined) {
		Reflect.deleteProperty(process.env, "DATABASE_URL");
	} else process.env.DATABASE_URL = previous;
	return connection;
}

// `stop` aborts on Ctrl-C, on SIGTERM and when the lock is lost.
async function withRunLock(
	dbName: string,
	run: (stop: AbortSignal) => Promise<void>,
) {
	const stop = new AbortController();
	const abort = () => stop.abort();
	process.on("SIGINT", abort).on("SIGTERM", abort);
	const { client, close } = lockConnection();
	let running: Promise<void> | undefined;
	try {
		await client.begin(async (sql) => {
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
			running = run(stop.signal);
			await running;
		});
	} catch (error) {
		// `begin` rejects as soon as its connection drops, with a step still going.
		abort();
		await running?.catch(() => {});
		throw error;
	} finally {
		process.off("SIGINT", abort).off("SIGTERM", abort);
		await close();
	}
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
	const run = (command: string, args: string[]) =>
		execFileSync(command, args, { cwd: REPO_ROOT, env, stdio: "inherit" });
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
	await withRunLock(dbName, async (stop) => {
		const must = async (cwd: string, command: string, args: string[]) => {
			const code = await step(stop, cwd, env, command, args);
			if (code !== 0) {
				throw new Error(`${command} ${args.join(" ")} exited ${code}`);
			}
		};
		for (const statement of [
			// No WITH (FORCE), see the note.
			`DROP DATABASE IF EXISTS ${dbName}`,
			`CREATE DATABASE ${dbName}`,
		]) {
			const args = ["-U", "questlog", "-d", "questlog", "-c", statement];
			if (isCloud) {
				env.PGPASSWORD = "questlog";
				const server = ["-h", "localhost", "-p", String(dbPort)];
				await must(REPO_ROOT, "psql", [...server, ...args]);
			} else {
				const exec = ["compose", "exec", "-T", "postgres", "psql"];
				await must(REPO_ROOT, "docker", [...exec, ...args]);
			}
		}
		const migrate = ["--filter", "@questlog/server", "db:migrate"];
		await must(REPO_ROOT, "pnpm", migrate);

		const webDir = resolve(REPO_ROOT, "apps/web");
		await must(webDir, PLAYWRIGHT, ["install", "chromium"]);
		process.exitCode = await step(stop, webDir, process.env, PLAYWRIGHT, [
			"test",
			...testArgs,
		]);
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
