import { execFileSync } from "node:child_process";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	SECURITY_REPO,
	listBlockers,
	listBlocking,
	listIssueTickets,
	ownIssuesAt,
	planPath,
	ticketConfigAt,
} from "./issues.js";
import { probeIssues } from "./probe-issues.js";

const LIST = "repos/{owner}/{repo}/issues?state=all&per_page=100";
const PULLS = "repos/{owner}/{repo}/pulls?state=all&per_page=100";
const blockedBy = (n: number) =>
	`repos/{owner}/{repo}/issues/${n}/dependencies/blocked_by`;

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "issues-"));
	mkdirSync(join(dir, "bin"));
	// Real jq over canned responses, so the --jq projection is tested too.
	const gh = join(dir, "bin/gh");
	writeFileSync(
		gh,
		`#!/bin/bash
# gh api --paginate <path> --jq <expression>
file="${dir}/$(printf %s "$3" | tr -c 'a-zA-Z0-9' _)"
if [ -f "$file.refused" ]; then cat "$file.refused" >&2; exit 1; fi
[ -f "$file" ] || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }
exec jq -c "$5" "$file"
`,
	);
	chmodSync(gh, 0o755);
	vi.stubEnv("PATH", `${join(dir, "bin")}:${process.env.PATH}`);
});

afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(dir, { recursive: true, force: true });
});

const fixture = (path: string) => join(dir, path.replace(/[^a-zA-Z0-9]/g, "_"));
const respond = (path: string, body: unknown) =>
	writeFileSync(fixture(path), JSON.stringify(body));
const refuse = (path: string, message: string) =>
	writeFileSync(`${fixture(path)}.refused`, `${message}\n`);

const issue = (number: number, extra: Record<string, unknown> = {}) => ({
	number,
	title: `Issue ${number}`,
	user: { login: "someone" },
	labels: [],
	milestone: null,
	state: "open",
	state_reason: null,
	body: "",
	...extra,
});
const labels = (...names: string[]) => names.map((name) => ({ name }));

describe("listIssueTickets", () => {
	it("maps each label kind and the other ticket fields", () => {
		respond(LIST, [
			issue(400, {
				title: "T-007: faster search",
				user: { login: "alexmeyer27" },
				labels: labels(
					"priority:P0",
					"tier:M",
					"model:sonnet",
					"status:ready",
					"gate:strategy",
					"bug",
				),
				milestone: { title: "v1.6" },
				body: "line one\nline two",
				created_at: "2026-12-24T08:00:00Z",
				html_url: "https://github.com/o/r/issues/400",
			}),
		]);
		respond(blockedBy(400), [{ number: 12, title: "T-003: first" }]);

		const [ticket] = listIssueTickets(dir);

		expect(ticket).toEqual({
			id: "T-007",
			issueNumber: 400,
			title: "T-007: faster search",
			author: "alexmeyer27",
			priority: "P0",
			tier: "M",
			model: "sonnet",
			status: "ready",
			gate: "strategy",
			milestone: "v1.6",
			body: "line one\nline two",
			state: "open",
			stateReason: null,
			createdAt: "2026-12-24T08:00:00Z",
			url: "https://github.com/o/r/issues/400",
		});
		expect(listBlockers(dir, 400)).toEqual(["T-003"]);
	});

	it("leaves a missing label, milestone and body unset", () => {
		respond(LIST, [issue(401, { body: null })]);
		expect(listIssueTickets(dir)[0]).toMatchObject({
			priority: undefined,
			tier: undefined,
			model: undefined,
			status: undefined,
			gate: undefined,
			milestone: undefined,
			body: "",
		});
	});

	it("takes the id from the issue number without T-### in the title", () => {
		respond(LIST, [issue(402, { title: "Follow-up to T-003" })]);
		respond(blockedBy(402), [{ number: 390, title: "Another" }]);
		expect(listIssueTickets(dir)[0]?.id).toBe("T-402");
		expect(listBlockers(dir, 402)).toEqual(["T-390"]);
	});

	it("returns bodies for the author's issues only, when given one", () => {
		respond(LIST, [
			issue(406, { user: { login: "Alex" }, body: "mine" }),
			issue(407, { body: "theirs" }),
		]);
		expect(listIssueTickets(dir, "alex").map((t) => t.body)).toEqual([
			"mine",
			"",
		]);
		expect(listIssueTickets(dir).map((t) => t.body)).toEqual([
			"mine",
			"theirs",
		]);
	});

	it("names another login's blocker by its number, when given an author", () => {
		respond(blockedBy(408), [
			{ number: 12, title: "T-003: mine", user: { login: "Alex" } },
			{ number: 13, title: "T-004: theirs", user: { login: "someone" } },
		]);
		expect(listBlockers(dir, 408, "alex")).toEqual(["T-003", "T-13"]);
		expect(listBlockers(dir, 408)).toEqual(["T-003", "T-004"]);
	});

	it("does not return a pull request as a ticket", () => {
		respond(LIST, [
			issue(403, { pull_request: { url: "u" } }),
			issue(404, { state: "closed", state_reason: "not_planned" }),
		]);
		expect(listIssueTickets(dir)).toMatchObject([
			{ issueNumber: 404, state: "closed", stateReason: "not_planned" },
		]);
	});

	it("throws on two labels of one kind, naming the issue", () => {
		respond(LIST, [
			issue(405, { labels: labels("priority:P0", "priority:P1") }),
		]);
		expect(() => listIssueTickets(dir)).toThrow(/#405.*priority/);
	});
});

describe("the private security repo", () => {
	const PRIVATE_LIST = LIST.replace("{owner}/{repo}", SECURITY_REPO);

	it("names every ticket S-<issue number>, whatever its title says", () => {
		respond(PRIVATE_LIST, [
			issue(900, { title: "S-4 — placeholder" }),
			issue(901, { title: "T-003: placeholder" }),
		]);
		expect(
			listIssueTickets(dir, undefined, SECURITY_REPO).map((t) => t.id),
		).toEqual(["S-900", "S-901"]);
	});

	it("never makes a public issue's title an S- id", () => {
		respond(LIST, [issue(402, { title: "S-900: placeholder" })]);
		expect(listIssueTickets(dir)[0]?.id).toBe("T-402");
	});

	it.each([
		["the ticket author's", "Alex"],
		["another login's", "someone"],
	])("gives %s private blocker of a public issue its S- id", (_, login) => {
		respond(blockedBy(408), [
			{
				number: 900,
				title: "T-003: placeholder",
				user: { login },
				repository_url: `https://api.github.com/repos/${SECURITY_REPO}`,
			},
		]);
		expect(listBlockers(dir, 408, "alex")).toEqual(["S-900"]);
		expect(listBlockers(dir, 408)).toEqual(["S-900"]);
	});

	it("names its blockers there, and a public one by T-", () => {
		respond(blockedBy(900).replace("{owner}/{repo}", SECURITY_REPO), [
			{
				number: 901,
				title: "S-901 — placeholder",
				repository_url: `https://api.github.com/repos/${SECURITY_REPO}`,
			},
			{
				number: 12,
				title: "T-003: first",
				repository_url: "https://api.github.com/repos/o/r",
			},
		]);
		expect(listBlockers(dir, 900, undefined, SECURITY_REPO)).toEqual([
			"S-901",
			"T-003",
		]);
	});
});

describe("listBlocking", () => {
	it("gives the address of each open issue this one blocks", () => {
		respond("repos/{owner}/{repo}/issues/400/dependencies/blocking", [
			{ html_url: "u/1", state: "open" },
			{ html_url: "u/2", state: "closed" },
		]);
		expect(listBlocking(dir, 400)).toEqual(["u/1"]);
	});
});

const budgetJson = () =>
	JSON.stringify({
		trialsPassed: false,
		holidayUntil: "2027-01-04T00:00:00Z",
		ticketSource: "files",
		ticketAuthor: "alexmeyer27",
		modes: Object.fromEntries(
			["trial", "holiday", "normal"].map((mode) => [
				mode,
				{
					lanes: 1,
					usdCap: 15,
					ticketCap: 4,
					shiftsPerDay: 2,
					minHoursBetweenShifts: 5,
				},
			]),
		),
	});

const writeBudget = (content: string) => {
	mkdirSync(join(dir, "Docs/tickets"), { recursive: true });
	writeFileSync(join(dir, "Docs/tickets/budget.json"), content);
};

describe("planPath", () => {
	it("names the committed plan of a ticket", () => {
		expect(planPath("T-248")).toBe("Docs/tickets/plans/T-248.md");
	});
});

describe("ticketConfigAt", () => {
	const git = (...args: string[]) =>
		execFileSync(
			"git",
			["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
			{ cwd: dir, stdio: "pipe" },
		);
	const commit = () => {
		git("add", "-A");
		git("commit", "-qm", "c", "--allow-empty");
	};
	beforeEach(() => {
		git("init", "-q");
		commit();
	});

	it("reads the source and author committed at the ref, not the checkout's", () => {
		writeBudget(budgetJson());
		commit();
		writeBudget("{");
		expect(ticketConfigAt(dir, "HEAD")).toEqual({
			ticketSource: "files",
			ticketAuthor: "alexmeyer27",
		});
		writeBudget(budgetJson().replace('"files"', '"issues"'));
		commit();
		expect(ticketConfigAt(dir, "HEAD").ticketSource).toBe("issues");
	});

	it("means files where there is no budget.json", () => {
		expect(ticketConfigAt(dir, "HEAD").ticketSource).toBe("files");
	});

	it("throws on a budget.json or a ref it can't read", () => {
		expect(() => ticketConfigAt(dir, "nope")).toThrow();
		writeBudget("{");
		commit();
		expect(() => ticketConfigAt(dir, "HEAD")).toThrow(/budget\.json/);
	});
});

describe("ownIssuesAt", () => {
	const commit = (ticketSource: "files" | "issues") => {
		writeBudget(budgetJson().replace('"files"', `"${ticketSource}"`));
		for (const args of [
			["init", "-q"],
			["add", "Docs"],
			["commit", "-qm", "c"],
		]) {
			execFileSync(
				"git",
				["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
				{ cwd: dir, stdio: "pipe" },
			);
		}
	};

	it("is null where tickets are files", () => {
		commit("files");
		expect(ownIssuesAt(dir, "HEAD")).toBeNull();
	});

	it("returns the ticket author's issues only, each title on one line", () => {
		commit("issues");
		respond(LIST, [
			issue(1, {
				user: { login: "AlexMeyer27" },
				title: "one\u2028two\u2029three\r\nfour",
			}),
			issue(2, { title: "T-9: theirs" }),
		]);
		expect(ownIssuesAt(dir, "HEAD")?.map((t) => t.title)).toEqual([
			"one two three four",
		]);
	});
});

describe("probeIssues", () => {
	const probe = () => {
		writeBudget(budgetJson());
		const lines: string[] = [];
		const exitCode = probeIssues(dir, (line) => lines.push(line));
		return { exitCode, lines };
	};

	it("asks for the dependencies of the newest issue or pull request", () => {
		respond(LIST, [issue(5)]);
		respond(PULLS, [pullResponse(9)]);
		respond(blockedBy(9), []);
		const { exitCode, lines } = probe();
		expect(exitCode).toBe(0);
		expect(lines).toEqual([
			"budget.json: ticketSource files, ticketAuthor alexmeyer27",
			"list issues: allowed (HTTP 200), 1 ticket(s)",
			"dependencies of #9: allowed (HTTP 200), 0 blocker(s)",
		]);
	});

	it("reports a refusal with its status and carries on", () => {
		refuse(LIST, "gh: Resource not accessible by integration (HTTP 403)");
		respond(PULLS, [pullResponse(9)]);
		refuse(blockedBy(9), "gh: Not Found (HTTP 404)");
		const { exitCode, lines } = probe();
		expect(exitCode).toBe(0);
		expect(lines.slice(1)).toEqual([
			"list issues: refused (HTTP 403): gh: Resource not accessible by integration (HTTP 403)",
			"dependencies of #9: refused (HTTP 404): gh: Not Found (HTTP 404)",
		]);
	});

	it("says so when there is no number to ask about", () => {
		respond(LIST, []);
		respond(PULLS, []);
		expect(probe().lines.at(-1)).toBe(
			"dependencies: not probed, no issue or pull request number",
		);
	});

	it("does not call bad issue data a refusal, and exits non-zero", () => {
		respond(LIST, [issue(5, { labels: labels("tier:S", "tier:M") })]);
		respond(PULLS, [pullResponse(9)]);
		respond(blockedBy(9), []);
		const { exitCode, lines } = probe();
		expect(exitCode).toBe(1);
		expect(lines.slice(1)).toEqual([
			"list issues: error: issue #5 has more than one tier: label",
			"dependencies of #9: allowed (HTTP 200), 0 blocker(s)",
		]);
	});

	it.each([
		["refused (HTTP 403)", "gh: Forbidden (HTTP 403)", 0],
		["error", "gh: Bad Gateway (HTTP 502)", 1],
		["error", "error connecting to api.github.com", 1],
	])("reports a failed pull list as %s: %s", (verdict, message, code) => {
		respond(LIST, [issue(5)]);
		refuse(PULLS, message);
		respond(blockedBy(5), []);
		const { exitCode, lines } = probe();
		expect(exitCode).toBe(code);
		expect(lines.slice(2)).toEqual([
			`list pulls: ${verdict}: ${message}`,
			"dependencies of #5: allowed (HTTP 200), 0 blocker(s)",
		]);
	});
});

function pullResponse(number: number) {
	const ref = { ref: "x", repo: { full_name: "o/r" }, sha: "s" };
	return {
		number,
		title: "t",
		head: ref,
		base: ref,
		state: "open",
		merged_at: null,
		draft: false,
		user: { login: "someone" },
		created_at: "2026-12-24T00:00:00Z",
		html_url: "u",
	};
}
