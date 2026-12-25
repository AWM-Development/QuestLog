import {
	chmodSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Health } from "./wait-for-deploy.js";
import {
	type SmokeRun,
	type WatchDeps,
	runCli,
	watchDev,
} from "./watch-dev.js";

const SHA = "a".repeat(40);
const OLD = "b".repeat(40);

const smoke = (
	id: number,
	conclusion: string | null,
	event = "push",
	head_sha = SHA,
): SmokeRun => ({
	id,
	head_sha,
	event,
	status: conclusion === null ? "in_progress" : "completed",
	conclusion,
});

const on = (commit?: string): Health => ({ status: "ok", commit });

/** Dev that reports commits, with a dispatched run that ends in `conclusion`. */
function deps(conclusion: string, overrides: Partial<WatchDeps> = {}) {
	const runs: SmokeRun[] = [smoke(1, "success")];
	return {
		health: vi.fn(async (): Promise<Health | null> => on(SHA)),
		pushRuns: vi.fn(() => runs),
		developRuns: vi.fn(() => runs),
		dispatchSmoke: vi.fn(() => {
			runs.push(smoke(2, conclusion, "workflow_dispatch"));
		}),
		sleep: vi.fn(async () => {}),
		...overrides,
	};
}

async function watch(d: WatchDeps) {
	const result = await watchDev(SHA, d, { attempts: 3, intervalMs: 1 });
	return { code: result.code, text: result.messages.join("\n") };
}

describe("watchDev", () => {
	it("is healthy when a smoke run started on the new commit passes", async () => {
		const d = deps("success");
		const { code, text } = await watch(d);
		expect(code).toBe(0);
		expect(text).toContain("healthy");
		expect(d.dispatchSmoke).toHaveBeenCalledOnce();
	});

	it("waits for dev to move to the commit before starting the smoke test", async () => {
		const health = vi
			.fn(async (): Promise<Health | null> => on(SHA))
			.mockResolvedValueOnce(on(OLD))
			.mockResolvedValueOnce(null);
		expect((await watch(deps("success", { health }))).code).toBe(0);
	});

	it("is unknown when dev does not say what it runs, even with a green run", async () => {
		const d = deps("success", { health: async () => on() });
		const { code, text } = await watch(d);
		expect(code).toBe(4);
		expect(text).toContain("unknown");
		expect(text).not.toContain("healthy");
		expect(d.dispatchSmoke).not.toHaveBeenCalled();
	});

	it("does not wait for a commit dev says it does not know", async () => {
		const d = deps("success", { health: async () => on("unknown") });
		expect((await watch(d)).code).toBe(4);
		expect(d.sleep).not.toHaveBeenCalled();
		expect(d.dispatchSmoke).not.toHaveBeenCalled();
	});

	it("is unknown when dev stays on another commit", async () => {
		const { code } = await watch(
			deps("success", { health: async () => on(OLD) }),
		);
		expect(code).toBe(4);
	});

	it("is unknown when dev moves on while the smoke test runs", async () => {
		const health = vi
			.fn(async (): Promise<Health | null> => on(OLD))
			.mockResolvedValueOnce(on(SHA));
		expect((await watch(deps("success", { health }))).code).toBe(4);
	});

	it("does not take an earlier run for the one it started", async () => {
		const d = deps("success", { dispatchSmoke: vi.fn() });
		const { code } = await watch(d);
		expect(code).toBe(4);
	});

	it.each(["success", "failure"])(
		"is unknown when the run it started (%s) tested another commit",
		async (conclusion) => {
			const runs = [smoke(1, "success")];
			const d = deps("success", {
				developRuns: () => runs,
				dispatchSmoke: () => {
					runs.push(smoke(2, conclusion, "workflow_dispatch", OLD));
				},
			});
			const { code, text } = await watch(d);
			expect(code).toBe(4);
			expect(text).not.toContain("git revert");
		},
	);

	it.each(["cancelled", "skipped"])(
		"is unknown when the smoke run ends %s",
		async (conclusion) => {
			expect((await watch(deps(conclusion))).code).toBe(4);
		},
	);

	it("prints revert steps that go through a PR when the smoke test fails", async () => {
		const { code, text } = await watch(deps("failure"));
		expect(code).toBe(1);
		expect(text).toContain(`git revert --no-edit ${SHA}`);
		expect(text).toContain("base=develop");
		expect(text).not.toMatch(/push origin (HEAD:)?(refs\/heads\/)?develop/);
	});

	it.each<[string, () => Promise<Health | null>]>([
		["names no commit", async () => on()],
		["stays on the old one", async () => on(OLD)],
	])(
		"does not blame the merge for a failed run when dev %s",
		async (_label, health) => {
			const d = deps("success", {
				health,
				pushRuns: () => [smoke(1, "failure")],
			});
			const { code, text } = await watch(d);
			expect(code).toBe(4);
			expect(text).toContain("smoke run 1 ended in failure");
			expect(text).not.toContain("git revert");
		},
	);

	it("blames the merge when dev stops answering during the smoke test", async () => {
		const health = vi
			.fn(async (): Promise<Health | null> => null)
			.mockResolvedValueOnce(on(SHA));
		const { code, text } = await watch(deps("failure", { health }));
		expect(code).toBe(1);
		expect(text).toContain("git revert");
	});

	it("is unknown when there is no smoke run at all", async () => {
		const d = deps("success", {
			health: async () => null,
			pushRuns: () => [],
		});
		expect((await watch(d)).code).toBe(4);
	});
});

describe("watch-dev entry point", () => {
	const dirs: string[] = [];
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
	});

	it("reads one page of recent runs, with each run's commit", async () => {
		const dir = mkdtempSync(join(tmpdir(), "watch-dev-"));
		dirs.push(dir);
		const calls = join(dir, "calls");
		writeFileSync(
			join(dir, "gh"),
			`#!/bin/bash
echo "$*" >> "${calls}"
echo '${JSON.stringify(smoke(9, "success"))}'
`,
		);
		chmodSync(join(dir, "gh"), 0o755);
		vi.stubEnv("PATH", `${dir}:${process.env.PATH}`);
		// Dev names no commit, so nothing is dispatched.
		vi.stubGlobal("fetch", async () => Response.json({ status: "ok" }));
		expect((await runCli([SHA])).code).toBe(4);
		const asked = readFileSync(calls, "utf-8");
		expect(asked).toContain("per_page=20");
		expect(asked).toContain("head_sha}");
		expect(asked).not.toContain("--paginate");
		expect(asked).not.toContain("dispatches");
	});
});
