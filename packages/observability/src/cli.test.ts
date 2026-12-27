import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { testDbUrl } from "@questlog/core/db/test-db-url.js";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { ingestUsageArtifact, runIngestCli } from "./cli.js";
import * as schema from "./schema/tables.js";

const fixturesDir = fileURLToPath(new URL("./__fixtures__", import.meta.url));

// Graceful-degradation rationale: Docs/IMPLEMENTATION_NOTES.md § T-095.
describe("runIngestCli — graceful degradation (T-095)", () => {
	let warnSpy: ReturnType<typeof vi.spyOn>;
	let errorSpy: ReturnType<typeof vi.spyOn>;

	beforeEach(() => {
		warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
		errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
	});

	afterEach(() => {
		warnSpy.mockRestore();
		errorSpy.mockRestore();
	});

	it("logs a warning and resolves cleanly when OBSERVABILITY_DATABASE_URL is unset", async () => {
		const loadDb = () =>
			Promise.reject(
				new Error(
					"OBSERVABILITY_DATABASE_URL environment variable is required",
				),
			);

		await expect(
			runIngestCli([`${fixturesDir}/T-999.usage.json`], loadDb),
		).resolves.toBeUndefined();

		expect(warnSpy).toHaveBeenCalledTimes(1);
		expect(warnSpy.mock.calls[0]?.[0]).toContain(
			"OBSERVABILITY_DATABASE_URL environment variable is required",
		);
	});

	it("logs a warning and resolves cleanly when OBSERVABILITY_DATABASE_URL points at an unreachable host", async () => {
		const client = postgres("postgres://user:pass@127.0.0.1:1/db", {
			connect_timeout: 2,
			max: 1,
		});
		const unreachableDb = drizzle(client, { schema });
		const loadDb = () => Promise.resolve({ db: unreachableDb });

		await expect(
			runIngestCli([`${fixturesDir}/T-999.usage.json`], loadDb),
		).resolves.toBeUndefined();

		expect(warnSpy).toHaveBeenCalledTimes(1);
		await client.end();
	});

	it("prints a usage error and sets a nonzero exit code when no usage.json path is given", async () => {
		const originalExitCode = process.exitCode;

		await runIngestCli([]);

		expect(errorSpy).toHaveBeenCalledTimes(1);
		expect(process.exitCode).toBe(1);
		process.exitCode = originalExitCode;
	});

	it("strips a leading literal '--' token (Docs/IMPLEMENTATION_NOTES.md § T-095)", async () => {
		// A db stub that never resolves a real query — sufficient here because
		// an unstripped "--" fails before any query is attempted (readFileSync("--")).
		// biome-ignore lint/suspicious/noExplicitAny: minimal structural stub, not a real Database
		const dbStub = { $client: { end: async () => {} } } as any;
		const loadDb = () => Promise.resolve({ db: dbStub });

		await runIngestCli(
			[
				"--",
				`${fixturesDir}/T-999.usage.json`,
				`${fixturesDir}/T-999-fixture-report.md`,
			],
			loadDb,
		);

		// Unstripped, argv[0] is literally "--" — readFileSync("--") ENOENTs
		// mentioning "'--'". Stripped, it reads the real fixture and fails
		// downstream instead (dbStub has no query methods) — a distinctly
		// different message proves the fixture path was actually reached.
		expect(warnSpy).toHaveBeenCalledTimes(1);
		expect(warnSpy.mock.calls[0]?.[0]).not.toContain("'--'");
	});
});

// A child process, because the .env load is a side effect of running cli.ts.
describe("ingest script — repo-root .env (T-182)", () => {
	const tsx = fileURLToPath(
		new URL("../node_modules/.bin/tsx", import.meta.url),
	);
	const cli = fileURLToPath(new URL("./cli.ts", import.meta.url));
	const databaseUrl = testDbUrl("questlog_test_observability");
	let root: string;
	let cwd: string;

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "questlog-cli-dotenv-"));
		cwd = join(root, "packages", "observability");
		mkdirSync(cwd, { recursive: true });
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	function runScript() {
		const { OBSERVABILITY_DATABASE_URL: _, ...env } = process.env;
		return spawnSync(tsx, [cli, `${fixturesDir}/T-999.usage.json`], {
			cwd,
			env,
			encoding: "utf-8",
		});
	}

	it("ingests when OBSERVABILITY_DATABASE_URL is set only in .env", async () => {
		writeFileSync(
			join(root, ".env"),
			`OBSERVABILITY_DATABASE_URL=${databaseUrl}\n`,
		);

		const result = runScript();

		const client = postgres(databaseUrl, { max: 1 });
		const deleted = await drizzle(client, { schema })
			.delete(schema.ticketRuns)
			.where(eq(schema.ticketRuns.ticketId, "T-999"))
			.returning();
		await client.end();

		expect(result.stderr).not.toContain("ingestion skipped");
		expect(result.stdout).toContain("Ingested");
		expect(deleted).toHaveLength(1);
	});

	it("still warns and exits 0 when neither the shell nor .env sets it", () => {
		const result = runScript();

		expect(result.stderr).toContain(
			"Observability ingestion skipped — OBSERVABILITY_DATABASE_URL environment variable is required",
		);
		expect(result.status).toBe(0);
	});
});

// Built from the templates on disk, so changing one fails here.
describe("ingestUsageArtifact — report type (T-222)", () => {
	const ticketId = "T-999-report-type";
	const client = postgres(testDbUrl("questlog_test_observability"), { max: 1 });
	const db = drizzle(client, { schema });
	let dir: string;

	function template(name: string) {
		const path = new URL(`../../../Docs/tickets/${name}`, import.meta.url);
		const block = readFileSync(path, "utf-8").match(
			/^```markdown\n([\s\S]*?)^```$/m,
		)?.[1];
		if (!block) throw new Error(`no markdown block in ${name}`);
		return block;
	}

	function reportWithOutcome(line: string) {
		const block = template("REPORT_TEMPLATE.md");
		const report = block.replace(/^\*\*Outcome:\*\*.*$/m, line);
		if (report === block) throw new Error("no Outcome line to replace");
		return report;
	}

	async function storedType(content: string) {
		const usagePath = join(dir, "usage.json");
		const reportPath = join(dir, "report.md");
		const fixture = JSON.parse(
			readFileSync(`${fixturesDir}/T-999.usage.json`, "utf-8"),
		);
		writeFileSync(
			usagePath,
			JSON.stringify({ ...fixture, ticket_id: ticketId }),
		);
		writeFileSync(reportPath, content);

		await ingestUsageArtifact(db, usagePath, reportPath);

		const [row] = await db
			.select()
			.from(schema.ticketReports)
			.where(eq(schema.ticketReports.ticketId, ticketId));
		return row?.reportType;
	}

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "questlog-cli-report-"));
	});

	afterEach(async () => {
		await db
			.delete(schema.ticketReports)
			.where(eq(schema.ticketReports.ticketId, ticketId));
		await db
			.delete(schema.ticketRuns)
			.where(eq(schema.ticketRuns.ticketId, ticketId));
		rmSync(dir, { recursive: true, force: true });
	});

	afterAll(async () => {
		await client.end();
	});

	it.each([
		["the blocked template", () => template("BLOCKED_TEMPLATE.md"), "blocked"],
		[
			"a blocked Outcome line",
			() => reportWithOutcome("**Outcome:** blocked"),
			"blocked",
		],
		[
			"won't-fix",
			() => reportWithOutcome("**Outcome:** won't-fix"),
			"wont_fix",
		],
		[
			"won’t-fix with a curly apostrophe",
			() => reportWithOutcome("**Outcome:** won’t-fix"),
			"wont_fix",
		],
		["wont_fix", () => reportWithOutcome("**Outcome:** wont_fix"), "wont_fix"],
		["shipped", () => reportWithOutcome("**Outcome:** shipped"), "shipped"],
		[
			"a shipped report that mentions BLOCKED",
			() =>
				`${reportWithOutcome("**Outcome:** shipped")}\nAn earlier run was — BLOCKED\n`,
			"shipped",
		],
	])("stores the right type for %s", async (_name, build, expected) => {
		expect(await storedType(build())).toBe(expected);
	});
});
