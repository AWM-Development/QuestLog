// The UI tests' local stack and data. `test:ui` runs this file first to set up
// the database; the config and tests import the rest.
import { execFileSync } from "node:child_process";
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

// Made up per run. The config sets it first and the test workers inherit it.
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

function provision() {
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
	for (const statement of [
		// No WITH (FORCE): a run already under way holds connections, so a second
		// one stops here instead of dropping the first one's database.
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
}

if (process.argv[1]?.endsWith("seed.ts")) provision();
