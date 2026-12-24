// The UI tests' local stack and data. `test:ui` runs this file first to set up
// the database; the config and tests import the rest.
import { execFileSync } from "node:child_process";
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
// Offsets from the worktree's own database port, so lanes never share a server.
export const apiPort = dbPort + 10_000;
export const webPort = dbPort + 12_000;
export const apiUrl = `http://localhost:${apiPort}`;
export const webUrl = `http://localhost:${webPort}`;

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
	const env = {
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

	run("docker", ["compose", "up", "-d"]);
	// Over TCP: the image's first-boot server answers on the socket only.
	inPostgres(
		"sh",
		"-c",
		"for i in $(seq 60); do pg_isready -h localhost -U questlog && exit 0; sleep 1; done; exit 1",
	);
	for (const statement of [
		`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`,
		`CREATE DATABASE ${DB_NAME}`,
	]) {
		inPostgres("psql", "-U", "questlog", "-d", "questlog", "-c", statement);
	}
	run("pnpm", ["--filter", "@questlog/server", "db:migrate"]);
}

if (process.argv[1]?.endsWith("seed.ts")) provision();
