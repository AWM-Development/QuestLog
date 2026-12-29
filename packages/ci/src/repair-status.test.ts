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
import type { ListedIssue } from "./issues.js";
import { ReadError } from "./pulls.js";
import { type RepairDeps, realDeps, repairStatus } from "./repair-status.js";
import { pull } from "./test-helpers.js";

const COMPLETE =
	"Branch: feat/m-x/t-1-a\n\nScope: do it.\n\nExit condition (machine-checkable):\n  - green\n";
const BANNER = "**NOT ELIGIBLE FOR AUTONOMOUS NIGHTLY EXECUTION.**\n";

const issue = (
	issueNumber: number,
	body: string,
	fields: Partial<ListedIssue> = {},
) =>
	({
		id: `T-${issueNumber}`,
		issueNumber,
		title: `Issue ${issueNumber}`,
		status: undefined,
		gate: undefined,
		body,
		state: "open",
		...fields,
	}) as ListedIssue;

function repair(issues: ListedIssue[], changes: Partial<RepairDeps> = {}) {
	const writes: string[] = [];
	const lines: string[] = [];
	repairStatus(
		{
			issues: () => issues,
			pulls: () => [],
			blockers: () => [],
			addBlocker: (n, blocker) => writes.push(`${n} blocked by ${blocker}`),
			addLabel: (n, label) => writes.push(`${n} ${label}`),
			...changes,
		},
		(line) => lines.push(line),
	);
	return { writes, out: lines.join("\n") };
}

describe("repairStatus", () => {
	it("gives a ticket marked for Alex status:owner", () => {
		const { writes, out } = repair([
			issue(1, `${BANNER}Only Alex can do this.\n\n${COMPLETE}`),
		]);
		expect(writes).toEqual(["1 status:owner"]);
		expect(out).toBe("repair  T-1  status:owner");
	});

	it.each([
		["a complete ticket", `${BANNER}\n${COMPLETE}`],
		["one naming a blocker", `${BANNER}Blocked on: T-2\n`],
	])("never makes %s with the banner ready", (_, body) => {
		const { writes, out } = repair([issue(1, body), issue(2, "x")]);
		expect(writes).toEqual([]);
		expect(out).toContain(
			"repair  T-1  no change: not eligible for unattended runs",
		);
	});

	it("makes a complete ticket ready", () => {
		const { writes, out } = repair([
			issue(1, COMPLETE.replaceAll("\n", "\r\n")),
		]);
		expect(writes).toEqual(["1 status:ready"]);
		expect(out).toBe("repair  T-1  status:ready");
	});

	it.each([
		["has a Gated on line", `Gated on: G-060\n${COMPLETE}`],
		["is gated and blocked", "Blocked on: T-2\nGated on: G-060\n"],
		["is not complete", "Scope: do it\n"],
		["is blocked on nothing findable", `Blocked on: Alex\n${COMPLETE}`],
		["is blocked on an unknown ticket", `Blocked on: T-2, T-99\n${COMPLETE}`],
		["is blocked on a private ticket", `Blocked on: S-900\n${COMPLETE}`],
		["is blocked on a gate", `Blocked on: G-060, T-2\n${COMPLETE}`],
		["names its blockers further down", `Blocked on:\n  - T-2\n${COMPLETE}`],
	])("leaves a ticket that %s", (_, body) => {
		const { writes, out } = repair([
			issue(1, body),
			issue(2, "x", { status: "ready" }),
		]);
		expect(writes).toEqual([]);
		expect(out).toMatch(/^repair {2}T-1 {2}no change: /);
	});

	it.each([
		["a bold Gated on", "**Gated on**: G-060"],
		["a Gated on heading", "## Gated on\n\nG-060"],
		["a wrapped Gated on", "This is gated\non G-060."],
		["a Blocked on heading over a list", "## Blocked on\n\n- T-2"],
		["a none that names a ticket", "Blocked on: none until T-2 ships"],
		["a list wrapped after a comma", "Blocked on: T-2,\n  T-3"],
		["a line wrapped before an and", "Blocked on: T-2\nand T-3"],
		["a list under the line", "Blocked on: T-2\n- T-3"],
		["a wrapped field name", "Blocked\non: T-2"],
		["a condition in words", "Blocked on: T-2 or Alex's answer"],
		["a table cell", "| Blocked on | T-2 |"],
		["a second mention in prose", "Blocked on: T-2\n\nAlso blocked on T-3."],
	])("leaves a complete ticket with %s unlabelled", (_, field) => {
		const { writes, out } = repair([
			issue(1, `${field}\n\n${COMPLETE}`),
			issue(2, "x", { status: "ready" }),
			issue(3, "x", { status: "ready" }),
		]);
		expect(writes).toEqual([]);
		expect(out).toMatch(/^repair {2}T-1 {2}no change: /);
	});

	it.each([
		["bold", "**Blocked on**: T-2"],
		["a heading with its value", "## Blocked on: T-2."],
		["a list item", "- **Blocked on:** `T-2` and PR #50"],
		["before another field", "Blocked on: T-2\nStrategy-gate flag: no"],
	])("reads a Blocked on line that is %s", (_, field) => {
		const { writes } = repair(
			[issue(1, `${field}\n\n${COMPLETE}`), issue(2, "x", { status: "ready" })],
			{ pulls: () => [pull({ number: 50, head: "feat/m/t-2-b" })] },
		);
		expect(writes).toEqual(["1 blocked by 2", "1 status:ready"]);
	});

	const SUFFIX = "— must be merged into develop first";

	it.each([
		["", `Blocked on: T-2 ${SUFFIX}`],
		[" with a period", `Blocked on: T-2 ${SUFFIX}.`],
		[
			" for two",
			"Blocked on: T-2, T-3 — must both be merged into develop first",
		],
	])("reads the documented line%s", (_, field) => {
		const { writes } = repair([
			issue(1, `${field}\n\n${COMPLETE}`),
			issue(2, "x", { status: "ready" }),
			issue(3, "x", { status: "ready" }),
		]);
		expect(writes).toContain("1 blocked by 2");
		expect(writes.at(-1)).toBe("1 status:ready");
	});

	it.each([
		[
			"a tag-like < before the field",
			"Compare a<b first.\nBlocked on: T-2\nThen map a->b.",
		],
		["the same around a gate", "Show <n open.\nGated on: G-060\n> quoted"],
		["or after the suffix", `Blocked on: T-2 ${SUFFIX}, or Alex decides`],
		["until in place of the suffix", "Blocked on: T-2 — until it ships"],
		["unless after the suffix", `Blocked on: T-2 ${SUFFIX} unless split`],
		["an entity between the words", "Blocked&nbsp;on: T-2"],
		["a tag between the words", "Gated<br>on: G-060"],
		["an HTML comment", "<!-- Blocked on: T-2 -->"],
		["a list after a blank line", "Blocked on: T-2\n\n- T-3"],
		["a numbered list after blank lines", "Blocked on: T-2\n\n\n1. T-3"],
		["a trailing comma", "Blocked on: T-2,"],
		["an underscored Gated on", "_Gated on_: G-060"],
		["a double-underscored Gated on", "__Gated on__: G-060"],
		["an underscored Gated on line", "_Gated on: G-060_"],
		["an underscored Gated on heading", "## _Gated on_"],
		["an underscored Blocked on, no colon", "_Blocked on_ T-2"],
		["an underscored Blocked on heading", "## __Blocked on__\n- T-2"],
	])("never makes a ticket with %s ready bare", (_, field) => {
		const { writes, out } = repair([
			issue(1, `${field}\n\n${COMPLETE}`),
			issue(2, "x", { status: "ready" }),
			issue(3, "x", { status: "ready" }),
		]);
		expect(writes).toEqual([]);
		expect(out).toMatch(/^repair {2}T-1 {2}no change: /);
	});

	it.each([
		["#", "#".repeat(10_000)],
		["list markers", "- ".repeat(5000)],
		["a field name apart", `blocked${" ".repeat(10_000)}x`],
		["a long list", `Blocked on: ${"T-2, ".repeat(2000)}x`],
		["spaces after the field", `Blocked on:${" ".repeat(10_000)}T-2 x`],
		["open tags", "gated<".repeat(2000)],
	])("reads a long run of %s at once", (_, line) => {
		const start = performance.now();
		repair([issue(1, `${line}\n\n${COMPLETE}`)]);
		expect(performance.now() - start).toBeLessThan(500);
	});

	it("takes a plain none for no blocker", () => {
		const { writes } = repair([issue(1, `Blocked on: none.\n\n${COMPLETE}`)]);
		expect(writes).toEqual(["1 status:ready"]);
	});

	it("adds a dependency on each open ticket the line names, then ready", () => {
		const { writes, out } = repair([
			issue(1, "**Blocked on:** T-2, T-3, and T-4\n"),
			issue(2, "x", { status: "ready" }),
			issue(3, "x", { status: "owner" }),
			issue(4, "x", { state: "closed" }),
		]);
		expect(writes).toEqual([
			"1 blocked by 2",
			"1 blocked by 3",
			"1 status:ready",
		]);
		expect(out).toContain("repair  T-1  status:ready, blocked by T-2, T-3");
	});

	it("takes a PR for its ticket, and needs nothing of a merged one", () => {
		const { writes } = repair(
			[
				issue(1, "Blocked on: PR #50, #51\n"),
				issue(2, "x", { status: "ready" }),
			],
			{
				pulls: () => [
					pull({ number: 50, head: "feat/m/t-2-b" }),
					pull({
						number: 51,
						state: "closed",
						mergedAt: "2026-12-24T10:00:00Z",
					}),
				],
			},
		);
		expect(writes).toEqual(["1 blocked by 2", "1 status:ready"]);
	});

	it.each([
		["a PR with no ticket", pull({ number: 50, head: "chore/x", title: "x" })],
		[
			"a fork's PR",
			pull({ number: 50, head: "feat/m/t-2-b", sameRepo: false }),
		],
	])("can't tell from %s", (_, pr) => {
		const { writes } = repair(
			[issue(1, "Blocked on: #50\n"), issue(2, "x", { status: "ready" })],
			{ pulls: () => [pr] },
		);
		expect(writes).toEqual([]);
	});

	it("takes an issue number that is no PR for that issue", () => {
		const { writes } = repair([
			issue(700, "Blocked on: #701\n"),
			issue(701, "x", { id: "T-5", status: "ready" }),
		]);
		expect(writes).toEqual(["700 blocked by 701", "700 status:ready"]);
	});

	it("adds no dependency the issue already has", () => {
		const { writes } = repair(
			[issue(1, "Blocked on: T-2\n"), issue(2, "x", { status: "ready" })],
			{ blockers: () => ["T-2"] },
		);
		expect(writes).toEqual(["1 status:ready"]);
	});

	it("leaves a ticket with a status, a closed one and a gate", () => {
		const { writes, out } = repair([
			issue(1, COMPLETE, { status: "parked" }),
			issue(2, COMPLETE, { state: "closed" }),
			issue(3, COMPLETE, { gate: "strategy" }),
			issue(4, COMPLETE, { title: "G-060: a question" }),
		]);
		expect(writes).toEqual([]);
		expect(out).toBe("");
	});

	it("isn't made ready when a dependency can't be added", () => {
		const { writes, out } = repair(
			[
				issue(1, "Blocked on: T-2\n"),
				issue(2, "x", { status: "ready" }),
				issue(3, COMPLETE),
			],
			{
				addBlocker: () => {
					throw new ReadError("gh: Server Error (HTTP 502)");
				},
			},
		);
		expect(writes).toEqual(["3 status:ready"]);
		expect(out).toContain("repair  T-1  failed: gh: Server Error (HTTP 502)");
	});

	it("prints a failed listing and never a body", () => {
		const { out } = repair([], {
			issues: () => {
				throw new ReadError("gh: Bad credentials (HTTP 401)");
			},
		});
		expect(out).toBe("repair  failed: gh: Bad credentials (HTTP 401)");
		expect(repair([issue(1, "secret words")]).out).not.toContain("secret");
	});
});

describe("repair-status, the real dependencies", () => {
	let dir: string;
	afterEach(() => {
		vi.unstubAllEnvs();
		rmSync(dir, { recursive: true, force: true });
	});

	/** A stand-in `gh` that logs each write and answers the reads. */
	function checkout() {
		dir = mkdtempSync(join(tmpdir(), "repair-"));
		const git = (...args: string[]) =>
			execFileSync(
				"git",
				["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
				{ cwd: dir, stdio: "pipe" },
			);
		mkdirSync(join(dir, "Docs/tickets"), { recursive: true });
		writeFileSync(
			join(dir, "Docs/tickets/budget.json"),
			readFileSync(
				join(__dirname, "../../../Docs/tickets/budget.json"),
				"utf-8",
			),
		);
		git("init", "-q");
		git("add", "-A");
		git("commit", "-qm", "c");
		git("update-ref", "refs/remotes/origin/develop", "HEAD");
		const raw = (number: number, body: string) => ({
			number,
			title: `T-${number}: x`,
			user: { login: "alexmeyer27" },
			labels: [],
			milestone: null,
			state: "open",
			state_reason: null,
			body,
			created_at: "2026-12-24T09:30:00Z",
			html_url: "u",
		});
		writeFileSync(
			join(dir, "issues.json"),
			JSON.stringify([raw(1, "Blocked on: T-2\n"), raw(2, "x")]),
		);
		mkdirSync(join(dir, "bin"));
		writeFileSync(
			join(dir, "bin/gh"),
			`#!/bin/bash
case "$*" in
*"issues?state=all"*) exec jq -c "$5" "${dir}/issues.json" ;;
*blocked_by*--jq*) ;;
*"--jq .id"*) echo 5550002 ;;
*) echo "$*" >> "${dir}/writes" ;;
esac
`,
		);
		chmodSync(join(dir, "bin/gh"), 0o755);
		vi.stubEnv("PATH", `${join(dir, "bin")}:${process.env.PATH}`);
	}

	it("writes with the calls COMMANDS.md gives", () => {
		checkout();

		repairStatus(realDeps(dir), () => {});

		expect(readFileSync(join(dir, "writes"), "utf-8").split("\n")).toEqual([
			"api repos/{owner}/{repo}/issues/1/dependencies/blocked_by -F issue_id=5550002",
			"api repos/{owner}/{repo}/issues/1/labels -f labels[]=status:ready",
			"",
		]);
	});
});
