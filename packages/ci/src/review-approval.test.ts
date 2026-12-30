import {
	chmodSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readPull } from "./pulls.js";
import { runCli, syncApproval } from "./review-approval.js";
import { countedVerdict, gitFixture, verdict } from "./test-helpers.js";

const OLD = "a".repeat(40);
const HEAD = "b".repeat(40);
const NEW = "c".repeat(40);
const BOT = "github-actions[bot]";
const REFUSED = "GitHub Actions is not permitted to approve pull requests.";

interface Comment {
	author: string;
	body: string;
}

interface Review {
	author: string;
	state: string;
	sha: string;
}

interface Setup {
	comments?: Comment[];
	reviews?: Review[];
	pr?: Record<string, unknown>;
	/** Applied as the approval lands: what happened while the run was busy. */
	during?: { sha?: string; comment?: Comment };
	/** Every approval is refused with this. */
	refusal?: string;
}

// A stand-in `gh` that keeps its state in a file: no real PR is touched.
const FAKE_GH = `#!/usr/bin/env node
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const file = process.env.FAKE_STATE;
const state = JSON.parse(fs.readFileSync(file, "utf-8"));
let method, jq, path;
const fields = {};
const args = process.argv.slice(3);
for (let i = 0; i < args.length; i++) {
	if (args[i] === "-X") method = args[++i];
	else if (args[i] === "--jq") jq = args[++i];
	else if (args[i] === "-f") {
		const [key, ...rest] = args[++i].split("=");
		fields[key] = rest.join("=");
	} else if (args[i] !== "--paginate") path = args[i];
}
method ??= Object.keys(fields).length ? "POST" : "GET";
const route = method + " " + path.replace("repos/{owner}/{repo}/", "").split("?")[0];
const comment = (author, body) =>
	state.comments.push({ id: ++state.nextId, user: { login: author }, body });
let out;
let m;
if (method !== "GET") state.writes.push(route);
if (route === "GET pulls/7") out = state.pr;
else if (route === "GET issues/7/comments") out = state.comments;
else if (route === "GET pulls/7/reviews") out = state.reviews;
else if (route === "GET issues") out = state.issues;
else if (route === "POST issues/7/comments") {
	comment("github-actions[bot]", fields.body);
	out = {};
} else if ((m = route.match(/^PATCH issues\\/comments\\/(\\d+)$/))) {
	state.comments.find((c) => c.id === Number(m[1])).body = fields.body;
	out = {};
} else if (route === "POST pulls/7/reviews") {
	if (state.refusal) {
		fs.writeFileSync(file, JSON.stringify(state));
		console.log(JSON.stringify({ message: "Unprocessable Entity", errors: [state.refusal] }));
		console.error("gh: " + state.refusal + " (HTTP 422)");
		process.exit(1);
	}
	out = { id: ++state.nextId, user: { login: "github-actions[bot]" }, state: fields.event + "D", commit_id: fields.commit_id, body: fields.body };
	state.reviews.push(out);
	if (state.during?.sha) state.pr.head.sha = state.during.sha;
	if (state.during?.comment) comment(state.during.comment.author, state.during.comment.body);
} else if ((m = route.match(/^PUT pulls\\/7\\/reviews\\/(\\d+)\\/dismissals$/))) {
	out = state.reviews.find((r) => r.id === Number(m[1]));
	out.state = "DISMISSED";
} else {
	console.error("unknown call: " + route);
	process.exit(1);
}
fs.writeFileSync(file, JSON.stringify(state));
const json = JSON.stringify(out);
process.stdout.write(jq ? execFileSync("jq", ["-c", jq], { input: json }) : json);
`;

const made: (() => void)[] = [];
afterEach(() => {
	vi.unstubAllEnvs();
	for (const remove of made.splice(0)) remove();
});

function fixture(setup: Setup = {}) {
	const repo = gitFixture();
	const bin = mkdtempSync(join(tmpdir(), "approval-gh-"));
	made.push(repo.remove, () => rmSync(bin, { recursive: true }));
	const sha = repo.commit({
		"Docs/tickets/budget.json": readFileSync(
			resolve(__dirname, "../../../Docs/tickets/budget.json"),
			"utf-8",
		).replace(/"ticketAuthor": "[^"]*"/, '"ticketAuthor": "alex"'),
	});
	repo.git("update-ref", "refs/remotes/origin/develop", sha);
	const user = (login: string) => ({ login });
	const file = join(bin, "state.json");
	writeFileSync(
		file,
		JSON.stringify({
			nextId: 100,
			writes: [],
			during: setup.during,
			refusal: setup.refusal,
			pr: {
				number: 7,
				title: "T-910: x",
				state: "open",
				user: user("alex"),
				head: { sha: HEAD, ref: "feat/m/t-910-x", repo: { full_name: "o/r" } },
				base: { ref: "develop", repo: { full_name: "o/r" } },
				labels: [],
				...setup.pr,
			},
			comments: (setup.comments ?? []).map(({ author, body }, i) => ({
				id: i + 1,
				user: user(author),
				body,
			})),
			reviews: (setup.reviews ?? []).map((r, i) => ({
				id: i + 50,
				user: user(r.author),
				state: r.state,
				commit_id: r.sha,
			})),
			issues: [
				{
					number: 900,
					title: "T-900: x",
					user: user("alex"),
					labels: [],
					milestone: null,
					state: "open",
					state_reason: null,
					body: "",
					created_at: "2026-12-24T09:30:00Z",
					html_url: "u",
				},
			],
		}),
	);
	writeFileSync(join(bin, "gh"), FAKE_GH);
	chmodSync(join(bin, "gh"), 0o755);
	vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
	vi.stubEnv("FAKE_STATE", file);
	const state = () => JSON.parse(readFileSync(file, "utf-8"));
	const change = (edit: (s: ReturnType<typeof state>) => void) => {
		const s = state();
		edit(s);
		writeFileSync(file, JSON.stringify(s));
	};
	return {
		dir: repo.dir,
		run: () => syncApproval(repo.dir, 7),
		change,
		writes: (): string[] => state().writes,
		/** The bot's approvals that still stand, by commit. */
		approved: (): string[] =>
			state()
				.reviews.filter(
					(r: { state: string; user: { login: string } }) =>
						r.state === "APPROVED" && r.user.login === BOT,
				)
				.map((r: { commit_id: string }) => r.commit_id),
		reviews: () => state().reviews,
		botComments: (): string[] =>
			state()
				.comments.filter(
					(c: { user: { login: string } }) => c.user.login === BOT,
				)
				.map((c: { body: string }) => c.body),
	};
}

const approvalOf = (sha: string, author = BOT) => ({
	author,
	state: "APPROVED",
	sha,
});

describe("syncApproval", () => {
	it.each([
		["a plain PASS", [verdict(HEAD)]],
		["a finding with a ticket", [countedVerdict(HEAD, 1, "Filed: T-900")]],
		["a finding with a reason", [countedVerdict(HEAD, 1, "Not filed: minor")]],
	])("approves the reviewed commit on %s", (_, comments) => {
		const f = fixture({ comments });
		f.run();
		expect(f.approved()).toEqual([HEAD]);
		expect(f.reviews()[0].body).toContain("must-approve list still waits");
		expect(f.botComments()).toEqual([]);
	});

	it("approves a PR on the must-approve list the same way", () => {
		const f = fixture({
			comments: [verdict(HEAD)],
			pr: { labels: [{ name: "needs-alex" }] },
		});
		f.run();
		expect(f.approved()).toEqual([HEAD]);
	});

	it.each([
		["a blocking finding", [verdict(HEAD, "FAIL")], "review failed"],
		[
			"an unfiled finding",
			[countedVerdict(HEAD, 2, "Filed: T-900")],
			"2 open findings and 1 ticket or reason",
		],
		[
			"a ticket that doesn't exist",
			[countedVerdict(HEAD, 1, "Filed: T-901")],
			"there is no ticket T-901",
		],
		["an older commit", [verdict(OLD)], "review of an older commit"],
	])("does not approve with %s, and says why once", (_, comments, why) => {
		const f = fixture({ comments });
		f.run();
		f.run();
		expect(f.approved()).toEqual([]);
		expect(f.botComments()).toEqual([expect.stringContaining(why)]);
		expect(f.writes()).toEqual(["POST issues/7/comments"]);
	});

	it("never quotes a comment", () => {
		const f = fixture({
			comments: [countedVerdict(HEAD, 2, "Not filed: SECRET-REASON")],
		});
		f.run();
		expect(f.botComments()).toHaveLength(1);
		expect(f.botComments()[0]).not.toContain("SECRET-REASON");
	});

	it("approves once however often it runs", () => {
		const f = fixture({ comments: [verdict(HEAD)] });
		f.run();
		f.run();
		expect(f.writes()).toEqual(["POST pulls/7/reviews"]);
	});

	it("dismisses the approval on a push, leaving the new head unapproved", () => {
		const f = fixture({ comments: [verdict(HEAD)] });
		f.run();
		f.change((s) => {
			s.pr.head.sha = NEW;
		});
		f.run();
		expect(f.approved()).toEqual([]);
		expect(f.botComments()).toEqual([
			expect.stringContaining("review of an older commit"),
		]);
	});

	it("dismisses the approval when a later verdict on the head fails", () => {
		const f = fixture({
			comments: [verdict(HEAD), verdict(HEAD, "FAIL")],
			reviews: [approvalOf(HEAD)],
		});
		f.run();
		expect(f.approved()).toEqual([]);
	});

	it("never touches a person's review", () => {
		const f = fixture({
			comments: [verdict(OLD)],
			reviews: [approvalOf(OLD, "alex")],
		});
		f.run();
		expect(f.reviews()[0].state).toBe("APPROVED");
	});

	it("updates the refusal comment once the PR passes", () => {
		const f = fixture({ comments: [verdict(HEAD, "FAIL")] });
		f.run();
		f.change((s) => {
			s.comments.push({
				id: 2,
				user: { login: "alex" },
				body: verdict(HEAD).body,
			});
		});
		f.run();
		f.run();
		expect(f.approved()).toEqual([HEAD]);
		expect(f.botComments()).toEqual([expect.stringContaining("Approved")]);
		expect(f.writes().filter((w) => w.startsWith("PATCH"))).toHaveLength(1);
	});

	it.each([
		["the head moves", { sha: NEW }],
		["a FAIL lands", { comment: verdict(HEAD, "FAIL") }],
	])("ends with no approval when %s during the run", (_, during) => {
		const f = fixture({ comments: [verdict(HEAD)], during });
		f.run();
		expect(f.writes()).toContain("POST pulls/7/reviews");
		expect(f.approved()).toEqual([]);
	});

	it("says which setting to turn on when Actions may not approve", () => {
		const f = fixture({ comments: [verdict(HEAD)], refusal: REFUSED });
		const messages = f.run();
		f.run();
		expect(messages).toEqual([expect.stringMatching(/^::warning::/)]);
		expect(f.botComments()).toEqual([
			expect.stringContaining(
				"Allow GitHub Actions to create and approve pull requests",
			),
		]);
		expect(f.botComments()[0]).toContain("Merging works as before");
	});

	it("gives GitHub's reason for any other refusal", () => {
		const f = fixture({ comments: [verdict(HEAD)], refusal: "Nope" });
		expect(f.run()).toEqual([expect.stringMatching(/^::warning::/)]);
		expect(f.botComments()).toEqual([
			expect.stringContaining("Nope (HTTP 422)"),
		]);
	});

	it.each([
		[
			"a stranger's verdict",
			{ comments: [{ ...verdict(HEAD), author: "eve" }] },
		],
		["no verdict", { comments: [] }],
		[
			"a fork",
			{
				pr: {
					head: { sha: HEAD, ref: "x", repo: { full_name: "eve/r" } },
				},
			},
		],
		["another author", { pr: { user: { login: "eve" } } }],
		["a closed PR", { pr: { state: "closed" } }],
		[
			"a PR into main",
			{ pr: { base: { ref: "main", repo: { full_name: "o/r" } } } },
		],
	])("does nothing for %s", (_, setup: Setup) => {
		const f = fixture({ comments: [verdict(HEAD)], ...setup });
		f.run();
		expect(f.writes()).toEqual([]);
	});
});

describe("runCli", () => {
	it("reports a failed call as a warning, without throwing", () => {
		const f = fixture();
		expect(runCli(f.dir, ["8"])).toEqual([
			expect.stringMatching(/^::warning::.*unknown call/),
		]);
	});

	it("takes only a PR number", () => {
		const f = fixture();
		expect(runCli(f.dir, ["7; true"])).toEqual([
			expect.stringMatching(/^::warning::Usage/),
		]);
	});
});

describe("readPull", () => {
	it("reads one PR with the fields listPulls gives", () => {
		const f = fixture();
		expect(readPull(f.dir, 7)).toMatchObject({
			number: 7,
			author: "alex",
			sha: HEAD,
			base: "develop",
			sameRepo: true,
			labels: [],
		});
	});
});

describe("the workflow", () => {
	const yml = readFileSync(
		resolve(__dirname, "../../../.github/workflows/review-approval.yml"),
		"utf-8",
	);
	const block = (key: string) =>
		yml.match(new RegExp(`^${key}:\\n((?: {2}.*\\n|\\n)+)`, "m"))?.[1] ?? "";

	it("runs on a verdict comment and on a push, and on nothing else", () => {
		expect([...block("on").matchAll(/^ {2}(\w+):/gm)].map((m) => m[1])).toEqual(
			["issue_comment", "pull_request_target"],
		);
		expect(block("on")).toContain("types: [created, edited]");
		expect(block("on")).toContain("types: [synchronize]");
		expect(yml).toContain(
			"github.event.comment.user.login == github.event.issue.user.login",
		);
		expect(yml).toContain("github.event.issue.pull_request");
		expect(yml).toContain("github.event.issue.state == 'open'");
		expect(yml).toContain(
			"contains(github.event.comment.body, 'Reviewed commit:')",
		);
	});

	it("can write to pull requests only, and is not cancelled by a newer run", () => {
		expect(block("permissions").trim().split(/\n\s*/)).toEqual([
			"contents: read",
			"issues: read",
			"pull-requests: write",
		]);
		expect(yml.match(/permissions:/g)).toHaveLength(1);
		expect(yml).not.toMatch(/^ *concurrency:/m);
	});

	it("checks out develop only, without credentials", () => {
		expect(yml.match(/actions\/checkout@/g)).toHaveLength(1);
		expect(yml).toMatch(
			/actions\/checkout@v5\n(?:.*\n){0,2} +with:\n +ref: develop\n +persist-credentials: false\n/,
		);
	});

	it("puts no event text in a run line, and ends green on a failed step", () => {
		const runs = [...yml.matchAll(/^\s*(?:- )?run: (.*)$/gm)].map((m) => m[1]);
		expect(runs.length).toBeGreaterThan(0);
		for (const run of runs) {
			expect(run).not.toMatch(/\$\{\{|^[|>]/);
		}
		const steps = yml
			.slice(yml.indexOf("steps:"))
			.split(/^ {6}- /m)
			.slice(1);
		for (const step of steps) {
			expect(step).toContain("continue-on-error: true");
		}
	});
});
