import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type Health,
	type WaitDeps,
	runCli,
	waitForDeploy,
} from "./wait-for-deploy.js";

const SHA = "a".repeat(40);
const OLD = "b".repeat(40);
const LATER = "c".repeat(40);

const on = (commit?: string): Health => ({ status: "ok", commit });

/** A clock that only moves when the wait sleeps. */
function deps(answers: (Health | null)[]) {
	let time = 0;
	let i = 0;
	return {
		health: vi.fn(
			async () => answers[Math.min(i++, answers.length - 1)] ?? null,
		),
		includesTarget: vi.fn((running: string) => running === LATER),
		now: () => time,
		sleep: vi.fn(async (ms: number) => {
			time += ms;
		}),
	} satisfies WaitDeps;
}

async function wait(d: WaitDeps) {
	const result = await waitForDeploy("dev", SHA, d);
	return { ok: result.ok, text: result.messages.join("\n") };
}

describe("waitForDeploy", () => {
	it("goes on once the pushed commit is running", async () => {
		const d = deps([on(OLD), null, on(SHA)]);
		expect((await wait(d)).ok).toBe(true);
		expect(d.health).toHaveBeenCalledTimes(3);
	});

	it("goes on when a later commit of the branch is running", async () => {
		const { ok, text } = await wait(deps([on(LATER)]));
		expect(ok).toBe(true);
		expect(text).toContain(LATER);
	});

	it.each([
		["says unknown", on("unknown")],
		["names no commit", on()],
	])("says so and goes on when the server %s", async (_label, health) => {
		const d = deps([health]);
		const { ok, text } = await wait(d);
		expect(ok).toBe(true);
		expect(text).toContain("::warning::");
		expect(text).toContain("unknown");
		expect(d.sleep).not.toHaveBeenCalled();
	});

	it("fails after 10 minutes on an old commit", async () => {
		const d = deps([on(OLD)]);
		const { ok, text } = await wait(d);
		expect(ok).toBe(false);
		expect(text).toContain(
			`dev is still running ${OLD}: the deploy did not happen`,
		);
		expect(d.now()).toBe(10 * 60_000);
	});

	it("keeps the old commit in the failure when the server then goes quiet", async () => {
		const { text } = await wait(deps([on(OLD), null]));
		expect(text).toContain(`dev is still running ${OLD}`);
	});

	it.each([
		["does not answer", null],
		["is not ok", { status: "down", commit: SHA }],
	])("fails when the server %s", async (_label, health) => {
		const { ok, text } = await wait(deps([health]));
		expect(ok).toBe(false);
		expect(text).toContain("never became healthy");
	});
});

describe("wait-for-deploy entry point", () => {
	const dirs: string[] = [];
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
	});

	/** A clone of a develop with three commits, checked out at the second. */
	function clone() {
		const dir = mkdtempSync(join(tmpdir(), "wait-for-deploy-"));
		dirs.push(dir);
		const git = (cwd: string, ...args: string[]) =>
			execFileSync("git", ["-C", cwd, ...args], { encoding: "utf-8" }).trim();
		const origin = join(dir, "origin");
		const work = join(dir, "work");
		execFileSync("git", ["init", "-q", "-b", "develop", origin]);
		const commit = (name: string) => {
			git(
				origin,
				"-c",
				"user.name=t",
				"-c",
				"user.email=t@t",
				"commit",
				"-q",
				"--allow-empty",
				"-m",
				name,
			);
			return git(origin, "rev-parse", "HEAD");
		};
		const first = commit("1");
		const second = commit("2");
		execFileSync("git", ["clone", "-q", origin, work]);
		// Pushed after the checkout, so the wait has to fetch it.
		const third = commit("3");
		vi.stubEnv("GUARD_REPO_ROOT", work);
		return { first, second, third };
	}

	const running = (commit: string) =>
		vi.stubGlobal("fetch", async () => Response.json(on(commit)));
	const args = ["http://dev.test", "dev", "develop"];

	it("accepts a later commit it had to fetch", async () => {
		const { second, third } = clone();
		vi.stubEnv("GITHUB_EVENT_NAME", "push");
		vi.stubEnv("GITHUB_SHA", second);
		running(third);
		expect((await runCli(args)).ok).toBe(true);
	});

	it("does not accept an earlier commit", async () => {
		const { first, second } = clone();
		vi.stubEnv("GITHUB_EVENT_NAME", "push");
		vi.stubEnv("GITHUB_SHA", second);
		running(first);
		expect((await runCli(args, { timeoutMs: 0, intervalMs: 1 })).ok).toBe(
			false,
		);
	});

	it("waits for the branch's head on a manual run", async () => {
		const { second, third } = clone();
		vi.stubEnv("GITHUB_EVENT_NAME", "workflow_dispatch");
		vi.stubEnv("GITHUB_SHA", second);
		running(second);
		const result = await runCli(args, { timeoutMs: 0, intervalMs: 1 });
		expect(result.ok).toBe(false);
		running(third);
		expect((await runCli(args)).ok).toBe(true);
	});

	it("rejects a call without its arguments", async () => {
		await expect(runCli(["http://dev.test"])).rejects.toThrow("Usage");
	});
});
