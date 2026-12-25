import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type GhRunner,
	createBoardService,
	parseTicketFile,
	runGh,
} from "./board.service.js";

const TICKET_WITH_NEITHER = `# T-100 — Neither field ticket

Milestone ref: M-TEST.1

Complexity tier: S

Strategy-gate flag: no

Priority: P2

Branch: feat/m-test/t-100-neither-field-ticket

Context files (load ONLY these):
  - foo.ts

Scope: does a thing.
`;

const TICKET_WITH_BOTH = `# T-101 — Both fields ticket

Milestone ref: M-TEST.1

Complexity tier: M

Priority: P0

Blocked on: T-099 — must be merged into develop first

Gated on: G-050 — must be resolved via /ungate first

Branch: feat/m-test/t-101-both-fields-ticket

Context files (load ONLY these):
  - bar.ts

Scope: does another thing.
`;

// Scope's prose runs well past the 160-char cap — the assertions below check
// the truncation boundary generically (length/ellipsis/prefix) rather than
// against this string's exact length, so they don't depend on precisely
// where the cut lands.
const LONG_SCOPE_PROSE =
	"Extend the board service to additionally parse a Branch field and a truncated Scope excerpt from each ticket file, reusing matchField exactly the way every other field already does its own parsing here.";

const TICKET_WITH_LONG_SCOPE = `# T-102 — Long scope ticket

Milestone ref: M-TEST.1

Complexity tier: S

Priority: P1

Branch: feat/m-test/t-102-long-scope-ticket

Context files (load ONLY these):
  - qux.ts

Scope: ${LONG_SCOPE_PROSE}

Out of scope:
  - Nothing relevant to this fixture.
`;

const SHORT_SCOPE_PROSE = "A short scope under the truncation cap.";

const TICKET_WITH_SHORT_SCOPE = `# T-103 — Short scope ticket

Milestone ref: M-TEST.1

Complexity tier: S

Priority: P1

Branch: feat/m-test/t-103-short-scope-ticket

Context files (load ONLY these):
  - quux.ts

Scope: ${SHORT_SCOPE_PROSE}

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol
`;

// Mimics a gate-stub-adjacent card: has a valid T-### header (so it still
// parses as a card) but predates the Branch:/Scope: fields entirely — the
// case parseTicketFile must fall back to null for, per T-165's Scope.
const TICKET_WITHOUT_BRANCH_OR_SCOPE = `# T-104 — Legacy ticket with no Branch or Scope field

Milestone ref: M-TEST.1

Complexity tier: XS

Priority: P2

Context files (load ONLY these):
  - legacy.ts
`;

// The old heuristic mistook this hard-wrapped "Note:" line for the next
// field and truncated the excerpt before it — see the test below.
const TICKET_WITH_SCOPE_FALSE_POSITIVE_LINE = `# T-105 — Scope with a false-positive-shaped hard-wrap ticket

Milestone ref: M-TEST.1

Complexity tier: S

Priority: P1

Branch: feat/m-test/t-105-scope-false-positive-line

Context files (load ONLY these):
  - corge.ts

Scope: Handle this case correctly and completely.
Note: fall back to null if the value is missing entirely.

Out of scope:
  - Nothing relevant to this fixture.
`;

const GATE_STUB = `# G-050 — Some open design question

Gate type: 🎨 design

Milestone ref: M-TEST.1

Opened: 2026-08-01 — by Alex/agent during planning

Context files (load ONLY these):
  - baz.ts

Open question: what should this look like?

Blocks: T-101 — Both fields ticket
`;

describe("parseTicketFile", () => {
	it("parses priority/tier/blocked-on/gated-on when both Blocked on and Gated on are present", () => {
		const card = parseTicketFile(
			TICKET_WITH_BOTH,
			"Docs/tickets/backlog/T-101-both-fields-ticket.md",
		);
		expect(card).toEqual({
			id: "T-101",
			title: "Both fields ticket",
			priority: "P0",
			complexityTier: "M",
			blockedOn: "T-099 — must be merged into develop first",
			gatedOn: "G-050 — must be resolved via /ungate first",
			branch: "feat/m-test/t-101-both-fields-ticket",
			scopeExcerpt: "does another thing.",
			status: "backlog",
			path: "Docs/tickets/backlog/T-101-both-fields-ticket.md",
		});
	});

	it("parses a ticket with neither Blocked on nor Gated on as null for both", () => {
		const card = parseTicketFile(
			TICKET_WITH_NEITHER,
			"Docs/tickets/queue/T-100-neither-field-ticket.md",
		);
		expect(card).toEqual({
			id: "T-100",
			title: "Neither field ticket",
			priority: "P2",
			complexityTier: "S",
			blockedOn: null,
			gatedOn: null,
			branch: "feat/m-test/t-100-neither-field-ticket",
			scopeExcerpt: "does a thing.",
			status: "queue",
			path: "Docs/tickets/queue/T-100-neither-field-ticket.md",
		});
	});

	it("truncates a Scope over 160 characters at the nearest preceding word boundary with a trailing …", () => {
		const card = parseTicketFile(
			TICKET_WITH_LONG_SCOPE,
			"Docs/tickets/queue/T-102-long-scope-ticket.md",
		);
		expect(card?.branch).toBe("feat/m-test/t-102-long-scope-ticket");
		expect(card?.scopeExcerpt?.length).toBeLessThanOrEqual(161); // 160 + the trailing "…"
		expect(card?.scopeExcerpt?.endsWith("…")).toBe(true);
		expect(
			LONG_SCOPE_PROSE.startsWith(card?.scopeExcerpt?.slice(0, -1) ?? ""),
		).toBe(true);
	});

	it("returns the full Scope text with no trailing … when it's under 160 characters", () => {
		const card = parseTicketFile(
			TICKET_WITH_SHORT_SCOPE,
			"Docs/tickets/queue/T-103-short-scope-ticket.md",
		);
		expect(card?.scopeExcerpt).toBe(SHORT_SCOPE_PROSE);
	});

	it("returns branch: null and scopeExcerpt: null for a ticket file with neither field (legacy/gate-stub-adjacent)", () => {
		const card = parseTicketFile(
			TICKET_WITHOUT_BRANCH_OR_SCOPE,
			"Docs/tickets/queue/T-104-legacy-ticket-with-no-branch-or-scope-field.md",
		);
		expect(card?.branch).toBeNull();
		expect(card?.scopeExcerpt).toBeNull();
	});

	it.each([
		["backlog", "backlog"],
		["queue", "queue"],
		["in-progress", "in-progress"],
		["done", "done"],
		["blocked", "blocked"],
	] as const)(
		"derives status %s from the Docs/tickets/%s/ folder",
		(folder, status) => {
			const card = parseTicketFile(
				TICKET_WITH_NEITHER,
				`Docs/tickets/${folder}/T-100-neither-field-ticket.md`,
			);
			expect(card?.status).toBe(status);
		},
	);

	it("derives status 'gated' for a ticket file directly under Docs/tickets/gated/", () => {
		const card = parseTicketFile(
			TICKET_WITH_NEITHER,
			"Docs/tickets/gated/T-100-neither-field-ticket.md",
		);
		expect(card?.status).toBe("gated");
	});

	it("does not derive 'gated' status for a file under Docs/tickets/gated/resolved/", () => {
		// gated/resolved/ isn't a pipeline status — a ticket file there is
		// legacy/inert, not a card on the board.
		const card = parseTicketFile(
			TICKET_WITH_NEITHER,
			"Docs/tickets/gated/resolved/T-100-neither-field-ticket.md",
		);
		expect(card).toBeNull();
	});

	it("skips a gate-stub (no T-### header) under Docs/tickets/gated/ rather than returning a malformed card", () => {
		const card = parseTicketFile(
			GATE_STUB,
			"Docs/tickets/gated/G-050-some-open-design-question.md",
		);
		expect(card).toBeNull();
	});

	it("does not truncate a Scope excerpt at a hard-wrapped line that merely looks like a field header (e.g. 'Note:'), the T-165 regression this ticket fixes", () => {
		const card = parseTicketFile(
			TICKET_WITH_SCOPE_FALSE_POSITIVE_LINE,
			"Docs/tickets/queue/T-105-scope-false-positive-line.md",
		);
		expect(card?.scopeExcerpt).toContain("Note: fall back to null");
	});

	it("returns null for a file outside any recognized pipeline folder", () => {
		const card = parseTicketFile(
			TICKET_WITH_NEITHER,
			"Docs/tickets/archive/T-100-x.md",
		);
		expect(card).toBeNull();
	});
});

describe("listBoard", () => {
	const treeResponse = {
		tree: [
			{
				path: "Docs/tickets/backlog/T-101-both-fields-ticket.md",
				type: "blob",
			},
			{
				path: "Docs/tickets/queue/T-100-neither-field-ticket.md",
				type: "blob",
			},
			{
				path: "Docs/tickets/gated/G-050-some-open-design-question.md",
				type: "blob",
			},
			{ path: "Docs/tickets/reports/T-055-x.md", type: "blob" },
			{ path: "Docs/tickets/backlog", type: "tree" },
		],
	};

	function makeGh(contentByPath: Record<string, string>): GhRunner {
		return vi.fn(async (args: string[]) => {
			if (args[0] === "api" && args[1]?.includes("/git/trees/")) {
				return treeResponse;
			}
			if (args[0] === "api" && args[1]?.includes("/contents/")) {
				const pathArg = args[1].split("/contents/")[1]?.split("?")[0];
				const decoded = decodeURIComponent(pathArg ?? "");
				return {
					content: Buffer.from(contentByPath[decoded] ?? "").toString("base64"),
				};
			}
			throw new Error(`unexpected gh invocation: ${args.join(" ")}`);
		});
	}

	it("fetches the Docs/tickets/ tree, parses each ticket file, and skips non-ticket/gate-stub files", async () => {
		const gh = makeGh({
			"Docs/tickets/backlog/T-101-both-fields-ticket.md": TICKET_WITH_BOTH,
			"Docs/tickets/queue/T-100-neither-field-ticket.md": TICKET_WITH_NEITHER,
			"Docs/tickets/gated/G-050-some-open-design-question.md": GATE_STUB,
		});

		const cards = await createBoardService(gh).list(() => 0);

		expect(cards.map((c) => c.id).sort()).toEqual(["T-100", "T-101"]);
	});

	it("does not re-fetch within the cache TTL, but does after it expires", async () => {
		const gh = makeGh({
			"Docs/tickets/backlog/T-101-both-fields-ticket.md": TICKET_WITH_BOTH,
			"Docs/tickets/queue/T-100-neither-field-ticket.md": TICKET_WITH_NEITHER,
			"Docs/tickets/gated/G-050-some-open-design-question.md": GATE_STUB,
		});
		const service = createBoardService(gh);

		let now = 0;
		const clock = () => now;

		await service.list(clock);
		const callsAfterFirst = (gh as ReturnType<typeof vi.fn>).mock.calls.length;

		now += 30_000; // within the 60s TTL
		await service.list(clock);
		expect((gh as ReturnType<typeof vi.fn>).mock.calls.length).toBe(
			callsAfterFirst,
		);

		now += 40_000; // past the 60s TTL (70s total)
		await service.list(clock);
		expect((gh as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(
			callsAfterFirst,
		);
	});
});

describe("listBoard with ticketSource issues", () => {
	const AUTHOR = "Ticket-Author";

	const budget = (ticketSource: string) =>
		JSON.stringify({
			trialsPassed: true,
			holidayUntil: "2027-01-04T00:00:00Z",
			ticketSource,
			ticketAuthor: AUTHOR,
			modes: Object.fromEntries(
				["trial", "holiday", "normal"].map((mode) => [
					mode,
					{
						lanes: 1,
						usdCap: 1,
						ticketCap: 1,
						shiftsPerDay: 1,
						minHoursBetweenShifts: 1,
					},
				]),
			),
		});

	interface FakeIssue {
		number: number;
		title: string;
		login?: string;
		labels?: string[];
		state?: string;
		body?: string | null;
		pullRequest?: boolean;
	}

	const apiIssue = ({
		number,
		title,
		login = "ticket-author",
		labels = [],
		state = "open",
		body = null,
		pullRequest,
	}: FakeIssue) => ({
		number,
		title,
		user: { login },
		labels: labels.map((name) => ({ name })),
		state,
		body,
		html_url: `https://github.com/o/r/issues/${number}`,
		...(pullRequest ? { pull_request: {} } : {}),
	});

	function makeGh(
		pages: FakeIssue[][],
		blockers: Record<number, FakeIssue[]> = {},
		config = budget("issues"),
	) {
		return vi.fn(async (args: string[]) => {
			const url = args.at(-1) ?? "";
			if (url.includes("/contents/Docs/tickets/budget.json?ref=develop")) {
				return { content: Buffer.from(config).toString("base64") };
			}
			const paginated = args.includes("--paginate") && args.includes("--slurp");
			const blockedBy = url.match(
				/\/issues\/(\d+)\/dependencies\/blocked_by/,
			)?.[1];
			if (paginated && blockedBy) {
				return [(blockers[Number(blockedBy)] ?? []).map(apiIssue)];
			}
			if (paginated && url.includes("/issues?state=all&per_page=100")) {
				return pages.map((page) => page.map(apiIssue));
			}
			throw new Error(`unexpected gh invocation: ${args.join(" ")}`);
		});
	}

	const list = (gh: GhRunner) => createBoardService(gh).list(() => 0);

	const columns: [string, Partial<FakeIssue>, string][] = [
		["ready", { labels: ["status:ready"] }, "queue"],
		["unlabelled", {}, "backlog"],
		["in progress", { labels: ["status:in-progress"] }, "in-progress"],
		["blocked", { labels: ["status:blocked"] }, "blocked"],
		["gated", { labels: ["status:gated"] }, "gated"],
		["closed", { state: "closed", labels: ["status:ready"] }, "done"],
	];

	it.each(columns)(
		"puts a %s issue in its column",
		async (_, issue, status) => {
			const cards = await list(
				makeGh([[{ number: 7, title: "T-007 — A ticket", ...issue }]]),
			);
			expect(cards.map((c) => c.status)).toEqual([status]);
		},
	);

	it("builds the whole card from the issue's title, labels and body", async () => {
		const gh = makeGh([
			[
				{
					number: 7,
					title: "T-101 — Both fields ticket",
					labels: ["priority:P0", "tier:M", "status:in-progress"],
					body: TICKET_WITH_BOTH.replace(/\n/g, "\r\n"),
				},
			],
		]);

		expect(await list(gh)).toEqual([
			{
				id: "T-101",
				title: "Both fields ticket",
				priority: "P0",
				complexityTier: "M",
				blockedOn: null,
				gatedOn: "G-050 — must be resolved via /ungate first",
				branch: "feat/m-test/t-101-both-fields-ticket",
				scopeExcerpt: "does another thing.",
				status: "in-progress",
				path: "https://github.com/o/r/issues/7",
			},
		]);
	});

	it("numbers a ticket after its issue when the title has no T-###", async () => {
		const [card] = await list(
			makeGh([[{ number: 412, title: "Fix the thing" }]]),
		);
		expect(card).toMatchObject({
			id: "T-412",
			title: "Fix the thing",
			priority: null,
			complexityTier: null,
			branch: null,
			scopeExcerpt: null,
		});
	});

	it("collapses line separators in a title", async () => {
		const [card] = await list(
			makeGh([[{ number: 7, title: "T-007 — a\r\nb\nc\u2028d\u2029e\rf" }]]),
		);
		expect(card?.title).toBe("a b c d e f");
	});

	it("returns every card of a listing with more than one page", async () => {
		const cards = await list(
			makeGh([
				[{ number: 1, title: "T-001 — one" }],
				[{ number: 2, title: "T-002 — two" }],
			]),
		);
		expect(cards.map((c) => c.id)).toEqual(["T-001", "T-002"]);
	});

	it("leaves out pull requests and gates", async () => {
		const cards = await list(
			makeGh([
				[
					{ number: 1, title: "T-001 — a PR", pullRequest: true },
					{ number: 2, title: "G-050 — a gate" },
					{ number: 3, title: "A gate", labels: ["gate:design"] },
					{ number: 4, title: "T-004 — a ticket" },
				],
			]),
		);
		expect(cards.map((c) => c.id)).toEqual(["T-004"]);
	});

	it("asks GitHub only for the ticket author's issues", async () => {
		const config = budget("issues").replace(AUTHOR, "a b&c");
		const gh = makeGh([[]], {}, config);

		await list(gh);

		expect(gh.mock.calls.flatMap(([args]) => args.at(-1))).toContain(
			"repos/AWM-Development/QuestLog/issues?state=all&per_page=100&creator=a%20b%26c",
		);
	});

	it("gives another login's issue no effect on any card", async () => {
		const own = [
			{ number: 1, title: "T-001 — mine", labels: ["status:ready"] },
		];
		const outsiders = [
			{
				number: 2,
				title: "T-001 — impostor",
				login: "someone-else",
				labels: ["status:blocked"],
				body: TICKET_WITH_BOTH,
			},
			{ number: 3, title: "T-003 — spam", login: "ticket-author-2" },
		];
		const gh = makeGh([[...own, ...outsiders]]);

		expect(await list(gh)).toEqual(await list(makeGh([own])));
		expect(gh.mock.calls.flat(2).join()).not.toMatch(/issues\/[23]\//);
	});

	it("holds a ready issue in backlog while any blocker is open, whoever opened it", async () => {
		const cards = await list(
			makeGh([[{ number: 9, title: "T-009 — x", labels: ["status:ready"] }]], {
				9: [
					{ number: 5, title: "T-005 — open" },
					{ number: 6, title: "T-999 — borrowed id", login: "someone-else" },
					{ number: 8, title: "T-008 — finished", state: "closed" },
				],
			}),
		);
		expect(cards[0]).toMatchObject({
			status: "backlog",
			// An outsider's title doesn't get to name itself on a card.
			blockedOn: "T-005,T-6",
		});
	});

	it("queues a ready issue whose blockers are all closed", async () => {
		const cards = await list(
			makeGh([[{ number: 9, title: "T-009 — x", labels: ["status:ready"] }]], {
				9: [{ number: 8, title: "T-008 — finished", state: "closed" }],
			}),
		);
		expect(cards[0]).toMatchObject({ status: "queue", blockedOn: null });
	});

	it("refuses two status labels on one issue, as the pipeline does", async () => {
		const gh = makeGh([
			[{ number: 7, title: "x", labels: ["status:ready", "status:gated"] }],
		]);
		await expect(list(gh)).rejects.toThrow("#7 has more than one status:");
	});

	it("reads ticket files when budget.json says files", async () => {
		const gh = vi.fn(async (args: string[]) => {
			const url = args.at(-1) ?? "";
			if (url.includes("/git/trees/")) {
				return {
					tree: [{ path: "Docs/tickets/queue/T-100-x.md", type: "blob" }],
				};
			}
			const content = url.includes("budget.json")
				? budget("files")
				: TICKET_WITH_NEITHER;
			if (url.includes("/contents/")) {
				return { content: Buffer.from(content).toString("base64") };
			}
			throw new Error(`unexpected gh invocation: ${args.join(" ")}`);
		});

		const cards = await list(gh);

		expect(cards.map((c) => c.path)).toEqual(["Docs/tickets/queue/T-100-x.md"]);
	});

	it("throws on an invalid budget.json", async () => {
		await expect(list(makeGh([], {}, budget("both")))).rejects.toThrow(
			"bad budget.json",
		);
	});
});

describe("runGh", () => {
	let dir: string | undefined;

	afterEach(() => {
		vi.unstubAllEnvs();
		if (dir) rmSync(dir, { recursive: true, force: true });
	});

	it("returns a listing larger than 1 MiB whole", async () => {
		dir = mkdtempSync(join(tmpdir(), "fake-gh-"));
		const gh = join(dir, "gh");
		writeFileSync(
			gh,
			`#!${process.execPath}\nprocess.stdout.write(JSON.stringify(["x".repeat(2 ** 21)]));\n`,
		);
		chmodSync(gh, 0o755);
		vi.stubEnv("PATH", `${dir}${delimiter}${process.env.PATH}`);

		const [text] = (await runGh(["api", "anything"])) as string[];

		expect(text).toHaveLength(2 ** 21);
	});
});
