import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkBudget } from "./budget-guard.js";
import {
	type ShiftRecord,
	formatRecord,
	parseRecord,
	readShiftRecords,
	recordPath,
} from "./shift-record.js";

const record: ShiftRecord = {
	shiftId: "shift-20261224T090000Z-ab12",
	sessionId: "sess-1",
	mode: "trial",
	started: true,
	startedAt: "2026-12-24T09:00:00.000Z",
	endedAt: "2026-12-24T10:30:00.000Z",
	spentUsd: 7.5,
	capUsd: 15,
	tickets: [{ id: "T-001", outcome: "merged", prs: [12], usd: 4 }],
	mergeOrder: [],
	reverts: [],
	securityFinding: false,
	stopReason: "nothing left to pick",
};

let root: string;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "shift-record-"));
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

const git = (...args: string[]) =>
	execFileSync(
		"git",
		["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
		{ cwd: root, encoding: "utf-8" },
	);

function save(value: ShiftRecord, body = "") {
	const path = join(root, recordPath(value));
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, formatRecord(value, body));
}

const earlier = (id: string, startedAt: string): ShiftRecord => ({
	...record,
	shiftId: id,
	startedAt,
	endedAt: new Date(Date.parse(startedAt) + 3_600_000).toISOString(),
});

describe("the record file", () => {
	it("is named by date and shift id", () => {
		expect(recordPath(record)).toBe(
			"Docs/tickets/shift-records/2026-12-24-shift-20261224T090000Z-ab12.md",
		);
	});

	it("round-trips its machine part and its prose", () => {
		const content = formatRecord(record, "## Needs Alex\n\nNothing.\n");
		expect(parseRecord(content, "r.md")).toEqual({
			record,
			body: "## Needs Alex\n\nNothing.\n",
		});
	});

	it("hides the machine part, whatever it says", () => {
		const content = formatRecord({ ...record, stopReason: "a --> b" }, "x\n");
		expect(content.split("-->")).toHaveLength(2);
		expect(parseRecord(content, "r.md").record.stopReason).toBe("a --> b");
	});

	it.each([true, false, 2, null])(
		"parses a securityFinding of %s",
		(securityFinding) => {
			const content = formatRecord({ ...record, securityFinding }, "");
			expect(parseRecord(content, "r.md").record.securityFinding).toBe(
				securityFinding,
			);
		},
	);

	it.each([
		["no front part", "# Shift\n"],
		["broken JSON", "<!-- shift-record\n{nope\n-->\n"],
		["a missing field", '<!-- shift-record\n{"shiftId":"s"}\n-->\n'],
	])("throws on %s, naming the file", (_label, content) => {
		expect(() => parseRecord(content, "r.md")).toThrow(/r\.md/);
	});
});

// Each test spawns git many times, which is slow beside the other suites.
describe("readShiftRecords", { timeout: 30_000 }, () => {
	it("reads the folder of a directory that is not a repository", () => {
		save(record);
		expect(readShiftRecords(root).map((r) => r.record.shiftId)).toEqual([
			record.shiftId,
		]);
	});

	it("counts merged, unmerged and not yet pushed records once each", () => {
		git("init", "-q", "-b", "develop");
		save(earlier("shift-merged", "2026-12-23T12:00:00Z"));
		git("add", "-A");
		git("commit", "-qm", "merged");
		git("update-ref", "refs/remotes/origin/develop", "HEAD");

		git("checkout", "-q", "-b", "trial");
		save(earlier("shift-unmerged", "2026-12-23T20:00:00Z"));
		git("add", "-A");
		git("commit", "-qm", "trial record");
		git("update-ref", "refs/remotes/origin/chore/shift-unmerged", "HEAD");
		git("checkout", "-q", "-b", "local");
		save(earlier("shift-local", "2026-12-24T01:00:00Z"));
		git("add", "-A");
		git("commit", "-qm", "not pushed");
		git("update-ref", "refs/heads/chore/shift-local", "HEAD");
		git("checkout", "-q", "develop");
		git("branch", "-qD", "trial", "local");

		const records = readShiftRecords(root).map((r) => r.record);
		expect(records.map((r) => r.shiftId).sort()).toEqual([
			"shift-local",
			"shift-merged",
			"shift-unmerged",
		]);
		expect(
			checkBudget({
				records,
				limits: {
					lanes: 1,
					usdCap: 15,
					ticketCap: 4,
					shiftsPerDay: 3,
					minHoursBetweenShifts: 1,
				},
				now: new Date("2026-12-24T10:00:00Z"),
			}),
		).toMatch(/3 shifts/);
	});

	it("ignores a branch that is not a shift or cloud session branch", () => {
		git("init", "-q", "-b", "develop");
		save(record);
		git("add", "-A");
		git("commit", "-qm", "x");
		git("update-ref", "refs/remotes/origin/feat/someone", "HEAD");
		git("checkout", "-q", "--orphan", "empty");
		git("rm", "-rqf", ".");

		expect(readShiftRecords(root)).toEqual([]);
	});

	it("keeps the later of two copies of one shift", () => {
		git("init", "-q", "-b", "develop");
		save({ ...record, stopReason: "first" });
		git("add", "-A");
		git("commit", "-qm", "x");
		git("update-ref", "refs/remotes/origin/chore/shift-a", "HEAD");
		save({
			...record,
			endedAt: "2026-12-24T10:45:00.000Z",
			stopReason: "last",
		});

		expect(readShiftRecords(root).map((r) => r.record.stopReason)).toEqual([
			"last",
		]);
	});

	/** A broken record committed to `ref`, `hoursOld` hours ago. */
	function broken(ref: string, hoursOld: number) {
		git("init", "-q", "-b", "work");
		const path = "Docs/tickets/shift-records/2026-12-20-shift-bad.md";
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), "nope\n");
		git("add", "-A");
		const date = new Date(Date.now() - hoursOld * 3_600_000).toISOString();
		execFileSync(
			"git",
			[
				"-c",
				"user.name=t",
				"-c",
				"user.email=t@example.com",
				"commit",
				"-qm",
				"x",
			],
			{ cwd: root, env: { ...process.env, GIT_COMMITTER_DATE: date } },
		);
		git("update-ref", ref, "HEAD");
		rmSync(join(root, "Docs"), { recursive: true });
		return path;
	}

	it("ignores, with a warning, an unreadable record on an old branch", () => {
		const path = broken("refs/remotes/origin/claude/old", 48);
		const warnings: string[] = [];

		expect(readShiftRecords(root, (w) => warnings.push(w))).toEqual([]);
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toContain(path);
		expect(warnings[0]).toContain("origin/claude/old");
	});

	it.each([
		["a branch updated in the last day", "refs/remotes/origin/claude/new", 2],
		["develop, however old", "refs/remotes/origin/develop", 200],
	])("stops on an unreadable record on %s", (_name, ref, hoursOld) => {
		const path = broken(ref, hoursOld);

		expect(() => readShiftRecords(root)).toThrow(
			`${path} on ${ref.replace("refs/remotes/", "")}`,
		);
	});
});
