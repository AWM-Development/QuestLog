import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveRepoRoot } from "./guard-utils.js";

const script = join(resolveRepoRoot(), "scripts/ci-start-server.sh");

const ANSWERS_HEALTH = `
const { createServer } = require("node:http");
createServer((req, res) => {
	res.statusCode = req.url === "/health" ? 200 : 404;
	res.end();
}).listen(Number(process.env.PORT), "0.0.0.0");
`;
const NEVER_LISTENS = "setInterval(() => {}, 1000);";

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
	const run = (
		body: string,
		{ limit = 15, env = {} as Record<string, string> } = {},
	) => {
		const bundle = join(dir, "main.cjs");
		writeFileSync(
			bundle,
			`require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
console.log("stand-in ran");
${body}`,
		);
		return spawnSync("bash", [script, bundle], {
			encoding: "utf8",
			timeout: 30_000,
			env: {
				PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
				CI_START_SERVER_TIMEOUT: String(limit),
				...env,
			},
		});
	};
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

	it("kills a bundle that ignores the request to stop", () => {
		const result = run(`process.on("SIGTERM", () => {});${ANSWERS_HEALTH}`);

		expect(result.status).toBe(0);
		expectStopped();
	});

	// Made-up addresses, standing for a database that holds real data.
	const ELSEWHERE = "postgresql://someone@db.example.com:7002/other";
	const PRINTS_WHAT_IT_GOT = `for (const key of ["DATABASE_URL", "OBSERVABILITY_DATABASE_URL", "VOYAGE_API_KEY", "ANTHROPIC_API_KEY"]) {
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

	it("uses port 5433 and the lane's own database in a cloud session", () => {
		const result = run(
			"console.log(process.env.DATABASE_URL); process.exit(1);",
			{ env: { CLAUDE_CODE_REMOTE: "true" } },
		);

		expect(result.stderr).toMatch(
			/localhost:5433\/questlog_test_server(_lane_[0-9a-f]{8})?\n/,
		);
	});
});
