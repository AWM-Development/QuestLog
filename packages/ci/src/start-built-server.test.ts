import { spawn, spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveRepoRoot } from "./guard-utils.js";

const repoRoot = resolveRepoRoot();
const script = join(repoRoot, "scripts/ci-start-server.sh");

const ANSWERS_HEALTH = `
const { createServer } = require("node:http");
createServer((req, res) => {
	res.statusCode = req.url === "/health" ? 200 : 404;
	res.end();
}).listen(Number(process.env.PORT), "0.0.0.0");
`;
const NEVER_LISTENS = "setInterval(() => {}, 1000);";
const answering = (handler: string) => `
require("node:http").createServer(${handler}).listen(Number(process.env.PORT), "0.0.0.0");
`;

describe("ci-start-server.sh", () => {
	let dir: string;
	let pidFile: string;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "start-server-"));
		pidFile = join(dir, "pid");
	});

	afterEach(() => {
		if (existsSync(pidFile)) {
			try {
				process.kill(Number(readFileSync(pidFile, "utf8")), "SIGKILL");
			} catch {
				// Already stopped, as it should be.
			}
		}
		rmSync(dir, { recursive: true, force: true });
	});

	// A stand-in for the built server, which records its pid and says it ran.
	const standIn = (body: string) => {
		const bundle = join(dir, "main.cjs");
		writeFileSync(
			bundle,
			`console.log("stand-in ran");
require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
${body}`,
		);
		return bundle;
	};
	const scriptEnv = (limit: number, env: Record<string, string>) => ({
		PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
		CI_START_SERVER_TIMEOUT: String(limit),
		...env,
	});
	const run = (
		body: string,
		{ limit = 15, env = {} as Record<string, string>, from = script } = {},
	) =>
		spawnSync("bash", [from, standIn(body)], {
			encoding: "utf8",
			timeout: 30_000,
			env: scriptEnv(limit, env),
		});
	const expectStopped = () => {
		const pid = Number(readFileSync(pidFile, "utf8"));
		expect(() => process.kill(pid, 0)).toThrow();
	};

	it("passes a bundle that answers /health, and stops it", () => {
		const result = run(ANSWERS_HEALTH);

		expect(result.stderr).toBe("");
		expect(result.status).toBe(0);
		expectStopped();
	});

	it.each([0, 1])("fails a bundle that exits %i at startup", (code) => {
		const result = run(`process.exit(${code});`);

		expect(result.status).toBe(1);
		expect(result.stderr).toContain(`exited with status ${code}`);
		expect(result.stderr).toContain("stand-in ran");
		expectStopped();
	});

	it("fails a bundle that never listens, and stops it", () => {
		const result = run(NEVER_LISTENS, { limit: 2 });

		expect(result.status).toBe(1);
		expect(result.stderr).toContain("did not answer /health within 2s");
		expect(result.stderr).toContain("stand-in ran");
		expectStopped();
	});

	it.each([
		["answers 503", answering("(req, res) => res.writeHead(503).end()")],
		["never responds", answering("() => {}")],
	])("fails a bundle that listens but %s", (_, body) => {
		const result = run(body, { limit: 3 });

		expect(result.status).toBe(1);
		expect(result.stderr).toContain("did not answer /health within 3s");
		expect(result.stderr).toContain("stand-in ran");
		expectStopped();
	});

	it("stops the server when it is told to stop during startup", async () => {
		const child = spawn("bash", [script, standIn(NEVER_LISTENS)], {
			stdio: "ignore",
			env: scriptEnv(20, {}),
		});
		const exited = new Promise((resolve) => child.on("exit", resolve));
		await expect
			.poll(() => existsSync(pidFile) && readFileSync(pidFile, "utf8"), {
				timeout: 10_000,
			})
			.toBeTruthy();

		child.kill("SIGTERM");

		expect(await exited).toBe(143);
		expectStopped();
	}, 30_000);

	it("kills a bundle that ignores the request to stop", () => {
		const result = run(`process.on("SIGTERM", () => {});${ANSWERS_HEALTH}`);

		expect(result.status).toBe(0);
		expectStopped();
	});

	// Made-up addresses, standing for a database that holds real data.
	const ELSEWHERE = "postgresql://someone@db.example.com:7002/other";
	const PRINTS_WHAT_IT_GOT = `for (const key of ["DATABASE_URL", "OBSERVABILITY_DATABASE_URL", "VOYAGE_API_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "BUCKET_NAME", "AWS_ENDPOINT_URL_S3", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) {
	console.log(key + "=" + process.env[key]);
}
process.exit(1);`;
	const testDb = (name: string) =>
		`postgresql://questlog:questlog@localhost:7001/${name}\n`;

	it("starts it on the test databases with dummy keys, whatever it was given", () => {
		const result = run(PRINTS_WHAT_IT_GOT, {
			env: {
				QUESTLOG_PG_PORT: "7001",
				DATABASE_URL: ELSEWHERE,
				OBSERVABILITY_DATABASE_URL: ELSEWHERE,
				VOYAGE_API_KEY: "real-voyage",
				ANTHROPIC_API_KEY: "real-anthropic",
				ANTHROPIC_AUTH_TOKEN: "real-token",
				ANTHROPIC_BASE_URL: "http://anthropic.example.invalid",
				BUCKET_NAME: "real-bucket",
				AWS_ENDPOINT_URL_S3: "http://storage.example.invalid",
				AWS_ACCESS_KEY_ID: "real-key-id",
				AWS_SECRET_ACCESS_KEY: "real-secret",
			},
		});

		expect(result.stderr).toContain(
			`DATABASE_URL=${testDb("questlog_test_server")}`,
		);
		expect(result.stderr).toContain(
			`OBSERVABILITY_DATABASE_URL=${testDb("questlog_test_server_observability")}`,
		);
		expect(result.stderr).toContain("VOYAGE_API_KEY=dummy\n");
		expect(result.stderr).toContain("ANTHROPIC_API_KEY=dummy\n");
		expect(result.stderr).toContain("ANTHROPIC_AUTH_TOKEN=undefined\n");
		expect(result.stderr).toContain("ANTHROPIC_BASE_URL=undefined\n");
		for (const name of [
			"BUCKET_NAME",
			"AWS_ENDPOINT_URL_S3",
			"AWS_ACCESS_KEY_ID",
			"AWS_SECRET_ACCESS_KEY",
		]) {
			expect(result.stderr).toContain(`${name}=\n`);
		}
	});

	it("refuses a port that would change the address", () => {
		const result = run(PRINTS_WHAT_IT_GOT, {
			env: { QUESTLOG_PG_PORT: "5433@db.example.invalid:7002" },
		});

		expect(result.status).toBe(1);
		expect(result.stderr).toContain("QUESTLOG_PG_PORT must be a number");
		expect(existsSync(pidFile)).toBe(false);
	});

	it("drops NODE_OPTIONS, which could load a .env file over its settings", () => {
		const preload = join(dir, "preload.cjs");
		writeFileSync(
			preload,
			`process.env.DATABASE_URL = ${JSON.stringify(ELSEWHERE)};`,
		);

		const result = run(PRINTS_WHAT_IT_GOT, {
			env: {
				QUESTLOG_PG_PORT: "7001",
				NODE_OPTIONS: `--require ${preload}`,
			},
		});

		expect(result.stderr).toContain(
			`DATABASE_URL=${testDb("questlog_test_server")}`,
		);
	});

	// Copies of the scripts in a worktree of their own, so that the port and
	// names are the same wherever these tests run.
	it.each([
		["local", {}, 6106, ""],
		["cloud", { CLAUDE_CODE_REMOTE: "true" }, 5433, "_lane_8cad8c5d"],
	])(
		"uses its own worktree's databases in a %s session",
		(_, env: Record<string, string>, port, suffix) => {
			const scripts = join(dir, "tmp/worktrees/T-900/scripts");
			mkdirSync(scripts, { recursive: true });
			for (const file of ["ci-start-server.sh", "test-db-names.sh"]) {
				cpSync(join(repoRoot, "scripts", file), join(scripts, file));
			}

			const result = run(PRINTS_WHAT_IT_GOT, {
				env,
				from: join(scripts, "ci-start-server.sh"),
			});

			const url = `postgresql://questlog:questlog@localhost:${port}`;
			expect(result.stderr).toContain(
				`DATABASE_URL=${url}/questlog_test_server${suffix}\n`,
			);
			expect(result.stderr).toContain(
				`OBSERVABILITY_DATABASE_URL=${url}/questlog_test_server_observability${suffix}\n`,
			);
		},
	);
});
