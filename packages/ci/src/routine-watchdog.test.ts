import { execFileSync } from "node:child_process";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type ShiftRecord,
	type StoredRecord,
	formatRecord,
	recordPath,
} from "../../core/src/usage-capture/shift-record.js";
import { ReadError } from "./pulls.js";
import {
	ALARM_AUTHOR,
	ALARM_TITLE,
	type WatchdogDeps,
	realDeps,
	runWatchdog,
} from "./routine-watchdog.js";
import { gitFixture } from "./test-helpers.js";

const NOW = new Date("2026-12-29T17:23:00Z");

const shift = (endedAt: string): ShiftRecord => ({
	shiftId: "shift-20261229T060000Z-ab12",
	sessionId: null,
	mode: "holiday",
	started: true,
	startedAt: "2026-12-29T06:00:00Z",
	endedAt,
	spentUsd: 1,
	capUsd: 2,
	tickets: [],
	mergeOrder: [],
	reverts: [],
	securityFinding: 0,
	stopReason: "done",
});

const stored = (endedAt: string): StoredRecord => ({
	path: "r.md",
	record: shift(endedAt),
	body: "",
});

const log = (body: string, author = "alex") => ({ author, body });

function deps(changes: Partial<WatchdogDeps> = {}) {
	const written = {
		open: vi.fn<WatchdogDeps["open"]>(),
		comment: vi.fn<WatchdogDeps["comment"]>(),
		close: vi.fn<WatchdogDeps["close"]>(),
	};
	return {
		now: NOW,
		records: () => [stored("2026-12-29T07:00:00Z")],
		emailLog: () => log("Last sent: 2026-12-29T14:00:00Z"),
		ticketAuthor: () => "alex",
		reportNames: () => ["quality-audit-2026-12-27.md"],
		openIssues: () => [] as ReturnType<WatchdogDeps["openIssues"]>,
		...changes,
		...written,
	};
}

const failing = (reason: string) => () => {
	throw new ReadError(reason);
};

const alarm = (number: number, author = ALARM_AUTHOR) => ({
	number,
	title: ALARM_TITLE,
	author,
});

describe("runWatchdog", () => {
	it("passes and writes nothing when everything ran", () => {
		const all = deps();
		expect(runWatchdog(all).code).toBe(0);
		expect(all.open).not.toHaveBeenCalled();
		expect(all.comment).not.toHaveBeenCalled();
		expect(all.close).not.toHaveBeenCalled();
	});

	it.each<[string, Partial<WatchdogDeps>, RegExp]>([
		[
			"an old shift record",
			{ records: () => [stored("2026-12-28T15:00:00Z")] },
			/Night shift: .*26 hours.*2026-12-28T15:00:00Z/,
		],
		[
			"no shift record at all",
			{ records: () => [] },
			/Night shift: .*none at all/,
		],
		[
			"an old email",
			{ emailLog: () => log("Last sent: 2026-12-28T15:00:00Z") },
			/Morning email: .*2026-12-28T15:00:00Z.*26 hours/,
		],
		[
			"an email never sent",
			{ emailLog: () => log("Last sent: never") },
			/Morning email: .*says "never"/,
		],
		[
			"a log with no time",
			{ emailLog: () => log("@someone hello") },
			/Morning email: (?!.*someone).*no time/,
		],
		[
			"a time that doesn't exist",
			{ emailLog: () => log("Last sent: 2026-99-99T00:00:00Z") },
			/Morning email: .*no time/,
		],
		[
			"a time in the future",
			{ emailLog: () => log("Last sent: 2027-01-05T00:00:00Z") },
			/Morning email: .*future/,
		],
		[
			"a log someone else opened",
			{
				emailLog: () => log("Last sent: 2026-12-29T14:00:00Z", "stranger"),
			},
			/Morning email: .*not opened by the ticket author/,
		],
		[
			"an old audit",
			{ reportNames: () => ["quality-audit-2026-12-20.md"] },
			/Sunday audit: .*8 days.*2026-12-20/,
		],
		[
			"only a future-dated shift record",
			{ records: () => [stored("2027-12-29T07:00:00Z")] },
			/Night shift: .*in the future: r\.md \(ended 2027-12-29T07:00:00Z\)/,
		],
		[
			"an old shift record beside a future-dated one",
			{
				records: () => [
					stored("2027-12-29T07:00:00Z"),
					stored("2026-12-28T15:00:00Z"),
				],
			},
			/Night shift: .*newest ended 2026-12-28T15:00:00Z\..*r\.md \(ended 2027/,
		],
		[
			"only a future-dated audit",
			{ reportNames: () => ["quality-audit-2027-12-27.md"] },
			/Sunday audit: .*8 days.*in the future: quality-audit-2027-12-27\.md/,
		],
		[
			"an old audit beside a future-dated one",
			{
				reportNames: () => [
					"quality-audit-2027-12-27.md",
					"quality-audit-2026-12-20.md",
				],
			},
			/Sunday audit: .*dated 2026-12-20\..*quality-audit-2027-12-27\.md/,
		],
		[
			"an unreadable shift record",
			{ records: failing("bad record") },
			/Night shift: could not be checked: bad record/,
		],
		[
			"a record that fails outside gh and git",
			{
				records: () => {
					throw new Error("bad shift record r.md: no machine part");
				},
			},
			/Night shift: could not be checked: .*no machine part/,
		],
		[
			"an unreadable log",
			{ emailLog: failing("Not Found (HTTP 404)") },
			/Morning email: could not be checked: Not Found \(HTTP 404\)/,
		],
		[
			"an unreadable ticket author",
			{ ticketAuthor: failing("no budget") },
			/Morning email: could not be checked: no budget/,
		],
		[
			"unreadable reports",
			{ reportNames: failing("git broke") },
			/Sunday audit: could not be checked: git broke/,
		],
	])("fails and opens an issue on %s", (_name, changes, said) => {
		const all = deps(changes);
		const { code, messages } = runWatchdog(all);
		expect(code).toBe(1);
		expect(messages.join("\n")).toMatch(said);
		expect(all.open).toHaveBeenCalledOnce();
		expect(all.open.mock.calls[0]?.[0]).toBe(ALARM_TITLE);
		expect(all.open.mock.calls[0]?.[1]).toMatch(said);
	});

	it("passes before the first audit, with records and reports of other kinds", () => {
		const all = deps({
			reportNames: () => ["T-682-quality-audit-command.md"],
		});
		expect(runWatchdog(all).code).toBe(0);
	});

	it("takes the newest of several audit reports, 8 days old at most", () => {
		const all = deps({
			reportNames: () => [
				"quality-audit-2026-12-06.md",
				"quality-audit-2026-12-21-2.md",
			],
		});
		expect(runWatchdog(all).code).toBe(0);
	});

	it("passes on a real recent shift and audit beside future-dated ones", () => {
		const all = deps({
			records: () => [
				stored("2027-12-29T07:00:00Z"),
				stored("2026-12-29T07:00:00Z"),
			],
			reportNames: () => [
				"quality-audit-2027-12-27.md",
				"quality-audit-2026-12-27.md",
			],
		});
		expect(runWatchdog(all).code).toBe(0);
	});

	it("allows a clock an hour ahead", () => {
		const all = deps({ records: () => [stored("2026-12-29T18:00:00Z")] });
		expect(runWatchdog(all).code).toBe(0);
	});

	it("comments on its open issue instead of opening another", () => {
		const all = deps({
			records: () => [],
			openIssues: () => [alarm(7)],
		});
		expect(runWatchdog(all).code).toBe(1);
		expect(all.comment).toHaveBeenCalledWith(
			7,
			expect.stringContaining("Night shift"),
		);
		expect(all.open).not.toHaveBeenCalled();
	});

	it("closes its issue when everything recovers", () => {
		const all = deps({ openIssues: () => [alarm(7), alarm(9)] });
		expect(runWatchdog(all).code).toBe(0);
		expect(all.close.mock.calls).toEqual([[7], [9]]);
	});

	it("ignores a stranger's issue with the same title", () => {
		const theirs = () => [alarm(7, "stranger")];
		const missing = deps({ records: () => [], openIssues: theirs });
		runWatchdog(missing);
		expect(missing.comment).not.toHaveBeenCalled();
		expect(missing.open).toHaveBeenCalledOnce();

		const fine = deps({ openIssues: theirs });
		runWatchdog(fine);
		expect(fine.close).not.toHaveBeenCalled();
	});

	it("still says what is missing when the issue can't be written", () => {
		const all = deps({
			records: () => [],
			openIssues: failing("rate limited (HTTP 403)"),
		});
		const { code, messages } = runWatchdog(all);
		expect(code).toBe(1);
		expect(messages.join("\n")).toContain("Night shift");
		expect(messages.join("\n")).toContain("rate limited (HTTP 403)");
	});

	it("errs, with the reason, when a recovered issue can't be closed", () => {
		const all = deps({ openIssues: failing("rate limited (HTTP 403)") });
		const { code, messages } = runWatchdog(all);
		expect(code).toBe(2);
		expect(messages.join("\n")).toContain("rate limited (HTTP 403)");
	});
});

// A stand-in `gh` on PATH: no real issue can be read or written.
describe("realDeps", () => {
	const made: (() => void)[] = [];
	afterEach(() => {
		vi.unstubAllEnvs();
		for (const remove of made.splice(0)) remove();
	});

	function fixture() {
		const repo = gitFixture();
		const bin = mkdtempSync(join(tmpdir(), "watchdog-gh-"));
		made.push(repo.remove, () => rmSync(bin, { recursive: true }));
		const calls = join(bin, "calls");
		writeFileSync(
			join(bin, "gh"),
			`#!/bin/sh
printf '%s\\n' "$*" >> "${calls}"
case "$*" in
*issues/953*) echo '{"author":"alex","body":"Last sent: never"}' ;;
*"state=open"*) echo '{"number":7,"title":"t","author":"a"}' ;;
esac
`,
		);
		chmodSync(join(bin, "gh"), 0o755);
		vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
		return { repo, calls: () => readFileSync(calls, "utf-8") };
	}

	it("reads only the records and reports that are on develop", () => {
		const { repo } = fixture();
		const onDevelop = shift("2026-12-28T07:00:00Z");
		const unmerged = {
			...shift("2026-12-29T07:00:00Z"),
			shiftId: "shift-20261229T090000Z-cd34",
		};
		const head = repo.commit({
			[recordPath(onDevelop)]: formatRecord(onDevelop, ""),
			"Docs/tickets/reports/quality-audit-2026-12-27.md": "x",
			"Docs/tickets/budget.json": readFileSync(
				join(__dirname, "../../../Docs/tickets/budget.json"),
				"utf-8",
			),
		});
		execFileSync("git", ["update-ref", "refs/remotes/origin/develop", head], {
			cwd: repo.dir,
		});
		mkdirSync(join(repo.dir, "Docs/tickets/shift-records"), {
			recursive: true,
		});
		writeFileSync(
			join(repo.dir, recordPath(unmerged)),
			formatRecord(unmerged, ""),
		);

		const real = realDeps(repo.dir);
		expect(real.records().map((s) => s.record.shiftId)).toEqual([
			onDevelop.shiftId,
		]);
		expect(real.reportNames()).toEqual(["quality-audit-2026-12-27.md"]);
		expect(real.ticketAuthor()).toBe("alexmeyer27");
	});

	it("passes its text to gh as arguments, never through a shell", () => {
		const { repo, calls } = fixture();
		const real = realDeps(repo.dir);
		expect(real.emailLog()).toEqual(log("Last sent: never"));
		expect(real.openIssues()).toEqual([{ number: 7, title: "t", author: "a" }]);
		real.open("a title", "@/etc/hosts $(exit 1)");
		real.comment(7, "a comment");
		real.close(7);
		expect(calls()).toContain("-f body=@/etc/hosts $(exit 1)");
		expect(calls()).toContain("issues/7/comments -f body=a comment");
		expect(calls()).toContain("-X PATCH repos/{owner}/{repo}/issues/7");
	});
});
