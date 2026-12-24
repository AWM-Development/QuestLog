import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readLedger } from "./diff-stat-sync.js";

const entry = {
	ticketId: "T-055",
	prNumber: 272,
	branch: "feat/m-obs/t-055-pr-diff-stat-sync",
	mergedAt: "2026-08-16T23:27:10Z",
};

// Each test runs real git, which passes 5s when another lane's suites are
// running on the same machine.
vi.setConfig({ testTimeout: 30_000 });

let root: string;

function git(cwd: string, ...args: string[]) {
	execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
		cwd,
		stdio: "pipe",
	});
}

/** A clone of a bare `origin`, optionally holding a `ticket-ledger` branch with one file. */
function cloneWithLedgerBranch(name: string, fileName?: string): string {
	const origin = join(root, `${name}.git`);
	const seed = join(root, `${name}-seed`);
	const clone = join(root, `${name}-clone`);
	git(root, "init", "--bare", "-b", "develop", origin);
	git(root, "clone", origin, seed);
	git(seed, "commit", "--allow-empty", "-m", "init");
	git(seed, "push", "origin", "HEAD:develop");
	git(root, "clone", origin, clone);
	// Pushed after cloning, so the reader has to fetch it.
	if (fileName) {
		git(seed, "switch", "--orphan", "ticket-ledger");
		writeFileSync(join(seed, fileName), JSON.stringify([entry]));
		git(seed, "add", fileName);
		git(seed, "commit", "-m", "ledger");
		git(seed, "push", "origin", "ticket-ledger");
	}
	return clone;
}

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "ledger-"));
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("readLedger", () => {
	it("reads the ledger from origin's ticket-ledger branch", async () => {
		const clone = cloneWithLedgerBranch("present", ".merge-ledger.json");
		expect(await readLedger(clone)).toEqual([entry]);
	});

	it("returns no entries when the branch is missing", async () => {
		const clone = cloneWithLedgerBranch("no-branch");
		expect(await readLedger(clone)).toEqual([]);
	});

	it("returns no entries when the branch has no ledger file", async () => {
		const clone = cloneWithLedgerBranch("no-file", "other.json");
		expect(await readLedger(clone)).toEqual([]);
	});
});
