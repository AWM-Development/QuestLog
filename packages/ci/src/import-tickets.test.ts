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
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
	type ApiResponse,
	type ImportApi,
	type ImportState,
	type SourceFile,
	type Sources,
	backtickMentions,
	loadSources,
	main,
	planImport,
	runImport,
} from "./import-tickets.js";
import type { PullDetails } from "./pulls.js";

const ME = "owner-account";

const DOCS = [
	"MILESTONES_BUGS.md",
	"MILESTONES_V1_6_MCP.md",
	"MILESTONES_V1_MCP.md",
];

const ref = (doc: string) =>
	`Milestone ref: M-X.1 (\`Docs/milestones/${doc}\`)`;

function file(
	folder: SourceFile["folder"],
	id: string,
	lines: string[],
	title = `${id} title`,
	addedOn?: string,
): SourceFile {
	return {
		folder,
		name: `${id}-slug.md`,
		content: [`# ${id} — ${title}`, ...lines].join("\n\n"),
		addedOn,
	};
}

const open = file("queue", "T-002", [
	ref("MILESTONES_V1_6_MCP.md"),
	"Complexity tier: M",
	"Priority: P0 (confirmed at draft time)",
	"Model: sonnet — evidence first",
	"Scope: ping @someone, but not `@scoped/pkg`.",
]);
const done = file(
	"done",
	"T-001",
	[ref("MILESTONES_V1_MCP.md"), "Model: haiku"],
	"Ship it",
	"2026-01-05",
);
const wontFix = file(
	"done",
	"T-003",
	["Milestone ref: none — ad hoc, not from MILESTONES_V1_MCP.md"],
	"Not doing it — WON'T FIX",
	"2026-02-01",
);
const blocked = file("backlog", "T-004", [
	ref("MILESTONES_BUGS.md"),
	"Blocked on: T-002 — must be merged into develop first (T-002 rewrites it)",
]);
const gated = file("backlog", "T-005", [
	ref("MILESTONES_V1_6_MCP.md"),
	"Gated on: G-001 — must be resolved via /ungate first",
]);
const gate = file("gated", "G-001", [
	"Gate type: 🧠 strategy",
	ref("MILESTONES_V1_6_MCP.md"),
]);

const sources: Sources = {
	files: [open, done, wontFix, blocked, gated, gate],
	milestoneDocs: DOCS,
};

const pull = (
	number: number,
	over: Partial<PullDetails> = {},
): PullDetails => ({
	number,
	title: "T-001: ship it",
	head: "feat/m-x/t-001-ship-it",
	base: "develop",
	state: "closed",
	mergedAt: "2026-01-04T10:00:00Z",
	sameRepo: true,
	draft: false,
	author: ME,
	createdAt: "2026-01-03T10:00:00Z",
	sha: "abc",
	url: "https://example.invalid/pr",
	labels: [],
	headRepo: null,
	...over,
});

interface FakeIssue {
	number: number;
	id: number;
	title: string;
	body: string;
	labels: string[];
	milestone: number | null;
	state: string;
	stateReason: string | null;
	author: string;
	pullRequest: boolean;
	blockedBy: number[];
}

/** GitHub in memory: it records every write and answers reads from them. */
class FakeGitHub implements ImportApi {
	labels: string[] = [];
	milestones: { number: number; title: string; state: string }[] = [];
	issues: FakeIssue[] = [];
	pulls: PullDetails[] = [];
	calls: { method: string; path: string; body: Record<string, unknown> }[] = [];
	/** Answers these instead of writing, once each, before the next write. */
	refusals: ApiResponse[] = [];
	/** The write with this index lands, then its response is lost. */
	loseResponseOf?: number;
	/** The write with this index never lands and the call throws. */
	dropWrite?: number;
	/** Writes accepted before every later one is refused. */
	quota = Number.POSITIVE_INFINITY;

	addIssue(over: Partial<FakeIssue> = {}): FakeIssue {
		const number = this.issues.length + 100;
		const issue: FakeIssue = {
			number,
			id: number * 1000,
			title: "",
			body: "",
			labels: [],
			milestone: null,
			state: "open",
			stateReason: null,
			author: ME,
			pullRequest: false,
			blockedBy: [],
			...over,
		};
		this.issues.push(issue);
		return issue;
	}

	addPull(over: Partial<PullDetails> = {}, issue: Partial<FakeIssue> = {}) {
		const number = this.addIssue({
			pullRequest: true,
			state: "closed",
			...issue,
		}).number;
		this.pulls.push(pull(number, over));
		return number;
	}

	private milestoneTitle(number: number | null) {
		return this.milestones.find((m) => m.number === number)?.title;
	}

	readState(blockedIds: string[]): ImportState {
		const idOf = (title: string) => title.split(" ")[0] ?? "";
		const value = (issue: FakeIssue, kind: string) =>
			issue.labels
				.find((label) => label.startsWith(`${kind}:`))
				?.slice(kind.length + 1);
		const blockers: Record<number, string[]> = {};
		for (const issue of this.issues) {
			if (!blockedIds.includes(idOf(issue.title))) continue;
			blockers[issue.number] = issue.blockedBy.map((number) =>
				idOf(this.issues.find((i) => i.number === number)?.title ?? ""),
			);
		}
		return {
			viewer: ME,
			labels: [...this.labels],
			milestones: this.milestones.map((m) => ({ ...m })),
			pulls: this.pulls,
			blockers,
			refs: this.issues.map((issue) => ({
				number: issue.number,
				id: issue.id,
				labels: [...issue.labels],
				milestone: this.milestoneTitle(issue.milestone) ?? null,
				state: issue.state,
				pullRequest: issue.pullRequest,
			})),
			issues: this.issues
				.filter((issue) => !issue.pullRequest)
				.map((issue) => ({
					id: idOf(issue.title),
					issueNumber: issue.number,
					title: issue.title,
					author: issue.author,
					priority: value(issue, "priority"),
					tier: value(issue, "tier"),
					model: value(issue, "model"),
					status: value(issue, "status"),
					gate: value(issue, "gate"),
					milestone: this.milestoneTitle(issue.milestone),
					body: issue.body,
					state: issue.state,
					stateReason: issue.stateReason,
				})),
		};
	}

	send(
		method: string,
		path: string,
		body: Record<string, unknown> = {},
	): ApiResponse {
		const refusal = this.refusals.shift();
		if (refusal) return refusal;
		if (this.calls.length >= this.quota) {
			return { status: 429, headers: {}, body: {} };
		}
		const index = this.calls.length;
		if (index === this.dropWrite) {
			this.dropWrite = undefined;
			throw new Error("connection reset");
		}
		this.calls.push({ method, path, body });
		const response = this.apply(method, path, body);
		if (index === this.loseResponseOf) throw new Error("connection reset");
		return response;
	}

	private apply(
		method: string,
		path: string,
		body: Record<string, unknown>,
	): ApiResponse {
		const [, , , kind, id, sub, name] = path.split("/");
		const ok = (value: unknown = {}) => ({
			status: method === "POST" ? 201 : 200,
			headers: {},
			body: value,
		});
		if (kind === "labels") {
			this.labels.push(body.name as string);
			return ok();
		}
		if (kind === "milestones") {
			if (method === "PATCH") {
				const found = this.milestones.find((m) => m.number === Number(id));
				if (found) found.state = body.state as string;
				return ok();
			}
			const made = {
				number: this.milestones.length + 1,
				title: body.title as string,
				state: "open",
			};
			this.milestones.push(made);
			return ok(made);
		}
		if (id === undefined) {
			const made = this.addIssue(body as Partial<FakeIssue>);
			return ok({ number: made.number, id: made.id });
		}
		const issue = this.issues.find((i) => i.number === Number(id));
		if (!issue) throw new Error(`no issue for ${path}`);
		if (sub === "labels" && method === "DELETE") {
			const gone = decodeURIComponent(name ?? "");
			issue.labels = issue.labels.filter((label) => label !== gone);
		} else if (sub === "labels") {
			issue.labels.push(...(body.labels as string[]));
		} else if (sub === "dependencies") {
			const blocker = this.issues.find((i) => i.id === body.issue_id);
			if (!blocker) throw new Error(`no blocker ${body.issue_id}`);
			if (issue.blockedBy.includes(blocker.number)) {
				return { status: 422, headers: {}, body: { message: "exists" } };
			}
			issue.blockedBy.push(blocker.number);
		} else {
			const { state_reason, ...rest } = body;
			Object.assign(issue, rest);
			if (state_reason !== undefined) {
				issue.stateReason = state_reason as string;
			}
		}
		return ok();
	}

	byTitle(id: string) {
		return this.issues.filter(
			(issue) => !issue.pullRequest && issue.title.startsWith(`${id} `),
		);
	}

	one(id: string): FakeIssue {
		const [found, extra] = this.byTitle(id).filter((i) => i.author === ME);
		if (!found || extra) throw new Error(`expected one issue for ${id}`);
		return found;
	}

	created() {
		return this.calls.filter(
			(call) => call.method === "POST" && /\/issues$/.test(call.path),
		);
	}

	milestone(title: string) {
		return this.milestones.find((m) => m.title === title);
	}
}

async function run(api: FakeGitHub, from: Sources = sources, write = true) {
	const lines: string[] = [];
	const sleeps: number[] = [];
	const result = await runImport({
		sources: from,
		api,
		write,
		log: (line) => lines.push(line),
		sleep: async (ms) => {
			sleeps.push(ms);
		},
	});
	return { ...result, output: lines.join("\n"), sleeps };
}

describe("an import into an empty repository", () => {
	it("creates the whole label vocabulary and one milestone per version doc", async () => {
		const api = new FakeGitHub();
		await run(api);

		expect(api.labels).toEqual([
			...["P0", "P1", "P2"].map((v) => `priority:${v}`),
			...["XS", "S", "M", "L", "D"].map((v) => `tier:${v}`),
			"model:sonnet",
			"model:haiku",
			...["ready", "gated", "blocked", "in-progress"].map((v) => `status:${v}`),
			"gate:design",
			"gate:strategy",
		]);
		expect(api.milestones.map((m) => m.title)).toEqual(["Bugs", "v1.6", "v1"]);
	});

	it("creates tickets in number order, then gates", async () => {
		const api = new FakeGitHub();
		await run(api);

		expect(api.created().map((call) => call.body.title)).toEqual([
			"T-001 — Ship it",
			"T-002 — T-002 title",
			"T-003 — Not doing it — WON'T FIX",
			"T-004 — T-004 title",
			"T-005 — T-005 title",
			"G-001 — G-001 title",
		]);
	});

	it("labels an open ticket from the leading value of each field", async () => {
		const api = new FakeGitHub();
		await run(api);
		const issue = api.one("T-002");

		expect(issue.labels).toEqual([
			"priority:P0",
			"tier:M",
			"model:sonnet",
			"status:ready",
		]);
		expect(issue.state).toBe("open");
		expect(issue.milestone).toBe(api.milestone("v1.6")?.number);
		expect(issue.body).not.toContain("# T-002");
		expect(issue.body).toContain("ping `@someone`, but not `@scoped/pkg`.");
	});

	it("closes a finished ticket with its ship date", async () => {
		const api = new FakeGitHub();
		await run(api);
		const issue = api.one("T-001");

		expect(issue).toMatchObject({
			state: "closed",
			stateReason: "completed",
			labels: ["priority:P1", "model:haiku"],
		});
		expect(issue.body).toContain("Shipped: 2026-01-05");
	});

	it("names a merged PR and gives it the milestone and labels", async () => {
		const api = new FakeGitHub();
		const number = api.addPull({}, { labels: ["priority:P0", "other"] });
		api.addPull({ head: "chore/bookkeeping", title: "T-001: tick the box" });
		api.addPull({ mergedAt: null });
		api.addPull({ sameRepo: false });
		await run(api);

		const issue = api.one("T-001");
		expect(issue.body).toContain("Shipped: 2026-01-04");
		expect(issue.body).toContain(`Shipped in #${number}`);
		expect(issue.body.match(/Shipped in .*/)?.[0]).toBe(
			`Shipped in #${number}`,
		);
		const tagged = api.issues.find((i) => i.number === number);
		// Added to, never replaced, and no second label of a kind it has.
		expect(tagged?.labels).toEqual(["priority:P0", "other", "model:haiku"]);
		expect(tagged?.milestone).toBe(api.milestone("v1")?.number);
		expect(
			api.calls.filter((call) =>
				call.path.startsWith(`repos/{owner}/{repo}/issues/${number + 1}`),
			),
		).toEqual([]);
	});

	it("closes a won't-fix as not planned, without a milestone", async () => {
		const api = new FakeGitHub();
		const { output } = await run(api);
		const issue = api.one("T-003");

		expect(issue).toMatchObject({
			state: "closed",
			stateReason: "not_planned",
			milestone: null,
		});
		expect(issue.body).toContain("Closed: 2026-02-01");
		expect(output).toMatch(/No milestone \(1\): T-003/);
	});

	it("turns Blocked on into a dependency, after every issue exists", async () => {
		const api = new FakeGitHub();
		await run(api);

		expect(api.one("T-004").blockedBy).toEqual([api.one("T-002").number]);
		expect(api.one("T-004").labels).toContain("status:ready");
		const paths = api.calls.map((call) => `${call.method} ${call.path}`);
		expect(
			paths.findIndex((path) => path.endsWith("/blocked_by")),
		).toBeGreaterThan(paths.lastIndexOf("POST repos/{owner}/{repo}/issues"));
	});

	it("plans one dependency for a blocker a line names twice", () => {
		const { writes } = planImport(sources, new FakeGitHub().readState([]));

		expect(
			writes.filter((write) => write.kind === "add-dependency"),
		).toHaveLength(1);
	});

	it("labels a gated ticket and a gate", async () => {
		const api = new FakeGitHub();
		await run(api);

		expect(api.one("T-005").labels).toContain("status:gated");
		expect(api.one("G-001").labels).toEqual(["gate:strategy"]);
	});

	it("maps the blocked and in-progress folders to their status", async () => {
		const api = new FakeGitHub();
		await run(api, {
			files: [
				file("blocked", "T-007", []),
				file("in-progress", "T-008", ["Gated on: G-009"]),
				file("in-progress", "T-009", []),
			],
			milestoneDocs: [],
		});

		expect(api.one("T-007").labels).toContain("status:blocked");
		expect(api.one("T-008").labels).toContain("status:gated");
		expect(api.one("T-009").labels).toContain("status:in-progress");
	});

	it("closes a milestone only when every issue in it is closed", async () => {
		const api = new FakeGitHub();
		await run(api);

		expect(api.milestone("v1")?.state).toBe("closed");
		expect(api.milestone("v1.6")?.state).toBe("open");
	});

	it("leaves a milestone open when someone else's issue in it is", async () => {
		const api = new FakeGitHub();
		api.milestones.push({ number: 1, title: "v1", state: "open" });
		api.addIssue({ title: "Something else", milestone: 1 });
		await run(api);

		expect(api.milestone("v1")?.state).toBe("open");
	});

	it("never writes a label outside the five kinds", async () => {
		const api = new FakeGitHub();
		api.addPull();
		await run(api);

		const written = api.calls.flatMap((call) => [
			...((call.body.labels as string[]) ?? []),
			...(call.path.endsWith("/labels") && call.body.name
				? [call.body.name as string]
				: []),
		]);
		expect(written.length).toBeGreaterThan(0);
		for (const label of written) {
			expect(label).toMatch(/^(priority|tier|model|status|gate):[\w-]+$/);
		}
	});
});

describe("running again", () => {
	it("writes nothing the second time", async () => {
		const api = new FakeGitHub();
		api.addPull();
		await run(api);
		api.calls = [];
		const second = await run(api);

		expect(api.created()).toEqual([]);
		expect(api.calls).toEqual([]);
		expect(second).toMatchObject({ ok: true, done: 0, left: 0 });
	});

	it("updates an issue with the same id instead of creating one", async () => {
		const api = new FakeGitHub();
		const existing = api.addIssue({
			title: "T-002 — an old title",
			body: "old",
			labels: ["status:blocked", "priority:P2", "keep-me"],
		});
		await run(api);

		expect(api.byTitle("T-002")).toEqual([existing]);
		expect(existing.title).toBe("T-002 — T-002 title");
		expect(existing.body).toContain("Scope:");
		expect(existing.labels.sort()).toEqual([
			"keep-me",
			"model:sonnet",
			"priority:P0",
			"status:ready",
			"tier:M",
		]);
	});

	it("drops the status of a ticket that has since finished", async () => {
		const api = new FakeGitHub();
		const existing = api.addIssue({
			title: "T-001 — Ship it",
			labels: ["status:in-progress"],
		});
		await run(api);

		expect(existing.state).toBe("closed");
		expect(existing.labels).not.toContain("status:in-progress");
	});

	it("finishes a run that was cut off, writing only the rest", async () => {
		const whole = new FakeGitHub();
		await run(whole);
		const api = new FakeGitHub();
		api.quota = 25;
		const first = await run(api);

		expect(first).toMatchObject({
			ok: false,
			done: 25,
			left: whole.calls.length - 25,
		});
		expect(first.output).toContain(
			`25 written, ${whole.calls.length - 25} left`,
		);

		api.quota = Number.POSITIVE_INFINITY;
		const second = await run(api);

		expect(second).toMatchObject({ ok: true, done: whole.calls.length - 25 });
		expect(api.calls).toHaveLength(whole.calls.length);
		expect(api.created()).toHaveLength(6);
	});
});

describe("a gh failure that isn't a refusal", () => {
	it("stops with the counts", async () => {
		const api = new FakeGitHub();
		api.dropWrite = 3;
		const { ok, done: written, left, output } = await run(api);

		expect(ok).toBe(false);
		expect(written).toBe(3);
		expect(output).toContain("connection reset");
		expect(output).toContain(`3 written, ${left} left`);
	});

	it("makes no duplicate after a create whose response was lost", async () => {
		const whole = new FakeGitHub();
		await run(whole);
		const api = new FakeGitHub();
		api.loseResponseOf = whole.calls.findIndex(
			(call) => call === whole.created()[1],
		);
		expect((await run(api)).ok).toBe(false);
		expect(api.byTitle("T-002")).toHaveLength(1);

		expect((await run(api)).ok).toBe(true);
		expect(api.created()).toHaveLength(6);
		for (const id of ["T-001", "T-002", "G-001"]) {
			expect(api.byTitle(id)).toHaveLength(1);
		}
	});
});

describe("someone else's issue with a ticket's title", () => {
	it("is never updated, closed, labelled or used as a blocker", async () => {
		const api = new FakeGitHub();
		const strangers = ["T-001", "T-002", "G-001"].map((id) =>
			api.addIssue({
				title: `${id} — not yours`,
				body: "theirs",
				author: "stranger",
			}),
		);
		const before = structuredClone(strangers);
		await run(api);

		expect(strangers).toEqual(before);
		expect(api.created()).toHaveLength(6);
		expect(api.one("T-004").blockedBy).toEqual([api.one("T-002").number]);

		api.calls = [];
		await run(api);
		expect(api.calls).toEqual([]);
	});

	it("is named by number only in the output", async () => {
		const api = new FakeGitHub();
		const theirs = api.addIssue({
			title: "T-002 — their words",
			author: "stranger",
		});
		api.addIssue({ title: "T-999 — no such ticket", author: "stranger" });
		const { output } = await run(api, sources, false);

		expect(output.match(/^Skipped .*$/gm)).toEqual([
			`Skipped issue #${theirs.number}: another account opened it under a ticket's title.`,
		]);
		expect(output).not.toContain("their words");
	});

	it("matches the running account whatever the login's case", async () => {
		const api = new FakeGitHub();
		api.addIssue({ title: "T-002 — old", author: ME.toUpperCase() });
		await run(api);

		expect(api.byTitle("T-002")).toHaveLength(1);
	});
});

describe("pacing and limits", () => {
	it("waits at least a second between writes", async () => {
		const api = new FakeGitHub();
		const { sleeps } = await run(api);

		expect(sleeps).toHaveLength(api.calls.length - 1);
		expect(Math.min(...sleeps)).toBeGreaterThanOrEqual(1000);
	});

	it("honours a short retry-after and carries on", async () => {
		const api = new FakeGitHub();
		api.refusals = [
			{ status: 403, headers: { "retry-after": "30" }, body: {} },
		];
		const { ok, sleeps } = await run(api);

		expect(ok).toBe(true);
		expect(sleeps).toContain(30_000);
		expect(api.created()).toHaveLength(6);
	});

	it("stops cleanly on a long retry-after", async () => {
		const api = new FakeGitHub();
		api.refusals = [
			{ status: 403, headers: { "retry-after": "3600" }, body: {} },
		];
		const { ok, done: written, output } = await run(api);

		expect(ok).toBe(false);
		expect(written).toBe(0);
		expect(output).toContain("3600 seconds");
		expect(api.calls).toEqual([]);
	});

	it("stops on any other refusal and says what it was", async () => {
		const api = new FakeGitHub();
		api.refusals = [
			{ status: 422, headers: {}, body: { message: "Validation Failed" } },
		];
		const { ok, output } = await run(api);

		expect(ok).toBe(false);
		expect(output).toContain("422");
		expect(output).toContain("Validation Failed");
	});
});

describe("a dry run", () => {
	it("makes no write call and prints every planned write", async () => {
		const api = new FakeGitHub();
		const { output, ok } = await run(api, sources, false);

		expect(ok).toBe(true);
		expect(api.calls).toEqual([]);
		const { writes } = planImport(sources, api.readState([]));
		expect(output).toContain("create issue T-002 — T-002 title");
		expect(output).toContain("add dependency T-004 blocked by T-002");
		expect(output).toContain(`${writes.length} writes`);
		expect(output).toMatch(/create-issue: 6/);
		expect(output).toContain("more than one run");
	});
});

describe("a Milestone ref that names a task id and no doc", () => {
	it("takes the doc that lists the task, and only one it lists", () => {
		const { repo } = fakeCheckout();
		writeFileSync(
			join(repo, "Docs/milestones/MILESTONES_V1_6_MCP.md"),
			"- [X] **M-X.1 — One** (T-002)\n- [ ] **M-X.3b — Three** mentions M-X.4\n",
		);
		const loaded = loadSources(repo);
		const { noMilestone } = planImport(
			{
				...loaded,
				files: [
					file("queue", "T-020", ["Milestone ref: M-X.1"]),
					file("queue", "T-021", ["Milestone ref: M-X.3b"]),
					file("queue", "T-022", ["Milestone ref: M-X.3"]),
					file("queue", "T-023", ["Milestone ref: M-X.4"]),
				],
			},
			new FakeGitHub().readState([]),
		);

		expect(noMilestone).toEqual(["T-022", "T-023"]);
	});
});

describe("files it cannot read cleanly", () => {
	it("lists them", () => {
		const { problems, writes } = planImport(
			{
				files: [
					file("queue", "T-010", [
						"Priority: urgent",
						"Model: Fable or Opus",
						"Blocked on: T-999",
					]),
					{ folder: "queue", name: "T-011-x.md", content: "no heading" },
				],
				milestoneDocs: [],
			},
			new FakeGitHub().readState([]),
		);

		expect(problems.join("\n")).toMatch(/T-010.*Priority/);
		expect(problems.join("\n")).toMatch(/T-010.*Model/);
		expect(problems.join("\n")).toMatch(/T-010.*T-999/);
		expect(problems.join("\n")).toMatch(/T-011.*heading/);
		const made = writes.flatMap((w) => (w.kind === "create-issue" ? [w] : []));
		expect(made[0]?.labels).toEqual(["status:ready"]);
	});
});

describe("backtickMentions", () => {
	it.each([
		["ask @alex now", "ask `@alex` now"],
		["(@org/team).", "(`@org/team`)."],
		["use `@scoped/pkg` here", "use `@scoped/pkg` here"],
		["``a ` @b``", "``a ` @b``"],
		["```\n@inside\n```\n@outside", "```\n@inside\n```\n`@outside`"],
		["~~~ts\n@inside\n~~~", "~~~ts\n@inside\n~~~"],
		["a lone ` tick\n\n@two `", "a lone ` tick\n\n`@two` `"],
		["- a ` tick\n- @item `", "- a ` tick\n- `@item` `"],
		["mail a@b.com or unpkg.com/@x/y", "mail a@b.com or unpkg.com/@x/y"],
	])("%j", (input, output) => {
		expect(backtickMentions(input)).toBe(output);
	});
});

const scratch: string[] = [];
const { PATH, GH_REPO, GH_LOG } = process.env;

afterEach(() => {
	for (const dir of scratch.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
	for (const [key, value] of Object.entries({ PATH, GH_REPO, GH_LOG })) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
});

function temp(): string {
	const dir = mkdtempSync(join(tmpdir(), "import-tickets-"));
	scratch.push(dir);
	return dir;
}

const created = `cat >/dev/null; printf 'HTTP/2.0 201 Created\\r\\nX-A: b\\r\\n\\r\\n{"number":1,"id":1}'`;

/** A checkout holding one open ticket, and a `gh` that only records itself. */
function fakeCheckout(onWrite = created) {
	const repo = temp();
	execFileSync("git", ["init", "-q"], { cwd: repo });
	for (const dir of ["Docs/tickets/queue", "Docs/milestones"]) {
		mkdirSync(join(repo, dir), { recursive: true });
	}
	writeFileSync(join(repo, "Docs/tickets/queue/T-002-slug.md"), open.content);
	writeFileSync(join(repo, "Docs/milestones/MILESTONES_V1_6_MCP.md"), "");

	const bin = temp();
	const log = join(bin, "calls.log");
	writeFileSync(log, "");
	writeFileSync(
		join(bin, "gh"),
		`#!/bin/bash
echo "\${GH_REPO:-unset} $*" >> "$GH_LOG"
case "$*" in
  "api user"*) echo ${ME} ;;
  *" -i "*) ${onWrite} ;;
esac
`,
	);
	chmodSync(join(bin, "gh"), 0o755);
	process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
	process.env.GH_LOG = log;
	process.env.GH_REPO = "";
	const calls = () => readFileSync(log, "utf-8").split("\n").filter(Boolean);
	return { repo, calls };
}

async function cli(repoRoot: string, args: string[]) {
	const lines: string[] = [];
	const code = await main(args, {
		repoRoot,
		log: (line) => lines.push(line),
		sleep: async () => {},
	});
	return { code, output: lines.join("\n") };
}

describe("the command line", () => {
	it.each([
		[["--write"]],
		[["--write", "--repo"]],
		[["--repo", "not-a-repo"]],
		[["--wirte"]],
	])("refuses %j before calling GitHub", async (args) => {
		const { repo, calls } = fakeCheckout();

		expect((await cli(repo, args)).code).toBe(1);
		expect(calls()).toEqual([]);
	});

	it("reads and writes only the --repo repository", async () => {
		const { repo, calls } = fakeCheckout();
		const { code } = await cli(repo, ["--write", "--repo", "me/scratch"]);

		expect(code).toBe(0);
		expect(calls().some((line) => line.includes("-X POST"))).toBe(true);
		expect(calls().some((line) => line.includes("--paginate"))).toBe(true);
		for (const line of calls()) expect(line).toMatch(/^me\/scratch /);
	});

	it.each([
		[
			"a lost connection",
			"cat >/dev/null; echo 'error connecting' >&2; exit 1",
			"connecting",
		],
		[
			"an error page",
			"cat >/dev/null; printf 'HTTP/2.0 502 Bad Gateway\\r\\n\\r\\n<html>'; exit 1",
			"502",
		],
	])("ends with the counts on %s", async (_, onWrite, says) => {
		const { repo } = fakeCheckout(onWrite);
		const { code, output } = await cli(repo, ["--write", "--repo", "me/x"]);

		expect(code).toBe(1);
		expect(output).toContain(says);
		expect(output).toMatch(/0 written, \d+ left/);
	});

	it("exits non-zero when GitHub can't be read", async () => {
		const { repo } = fakeCheckout();
		writeFileSync(
			join(process.env.PATH?.split(delimiter)[0] ?? "", "gh"),
			"#!/bin/bash\necho 'error connecting' >&2; exit 1\n",
		);
		const { code, output } = await cli(repo, ["--repo", "me/x"]);

		expect(code).toBe(1);
		expect(output).toContain("0 written");
	});

	it("is a dry run with --repo alone", async () => {
		const { repo, calls } = fakeCheckout();
		const { code, output } = await cli(repo, ["--repo", "me/scratch"]);

		expect(code).toBe(0);
		expect(output).toContain("create issue T-002");
		expect(calls().filter((line) => / -X | -i /.test(line))).toEqual([]);
		for (const line of calls()) expect(line).toMatch(/^me\/scratch /);
	});

	it("runs as a dry run from scripts/import-tickets.sh", () => {
		const { repo, calls } = fakeCheckout();
		const script = resolve(
			dirname(fileURLToPath(import.meta.url)),
			"../../../scripts/import-tickets.sh",
		);
		const output = execFileSync("bash", [script], {
			encoding: "utf-8",
			env: { ...process.env, GUARD_REPO_ROOT: repo },
		});

		expect(output).toContain("Dry run");
		expect(calls().filter((line) => / -X | -i /.test(line))).toEqual([]);
	});

	it("takes a ship date from when the file arrived in done/", () => {
		const { repo } = fakeCheckout();
		mkdirSync(join(repo, "Docs/tickets/done"));
		writeFileSync(join(repo, "Docs/tickets/done/T-001-slug.md"), done.content);
		const git = (...args: string[]) =>
			execFileSync(
				"git",
				["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args],
				{
					cwd: repo,
					env: { ...process.env, GIT_COMMITTER_DATE: "2026-03-09T12:00:00Z" },
				},
			);
		git("add", "-A");
		git("commit", "-qm", "add");

		const loaded = loadSources(repo);

		expect(loaded.files.map((f) => [f.folder, f.name, f.addedOn])).toEqual([
			["queue", "T-002-slug.md", undefined],
			["done", "T-001-slug.md", "2026-03-09"],
		]);
		expect(loaded.milestoneDocs).toEqual(["MILESTONES_V1_6_MCP.md"]);
	});
});
