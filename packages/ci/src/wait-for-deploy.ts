// Holds the smoke test back until the server runs the commit that was pushed,
// so it can't pass against old code. Run by .github/workflows/smoke-test.yml.
import { execFileSync } from "node:child_process";
import { isEntryPoint, resolveRepoRoot } from "./guard-utils.js";

export interface Health {
	status?: string;
	/** The commit the server is running, or "unknown". */
	commit?: string;
}

/** Null when the server doesn't answer. */
export async function fetchHealth(url: string): Promise<Health | null> {
	try {
		const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
		return response.ok ? ((await response.json()) as Health) : null;
	} catch {
		return null;
	}
}

/** Undefined when the server can't say. */
export function namedCommit(health: Health | null): string | undefined {
	return health?.commit === "unknown" ? undefined : health?.commit;
}

export interface WaitDeps {
	health: () => Promise<Health | null>;
	/** Whether `running` is a later commit of the branch that has the target. */
	includesTarget: (running: string) => boolean;
	now: () => number;
	sleep: (ms: number) => Promise<unknown>;
}

const DEFAULT_POLLING = { timeoutMs: 10 * 60_000, intervalMs: 15_000 };

export async function waitForDeploy(
	environment: string,
	target: string,
	deps: WaitDeps,
	{ timeoutMs, intervalMs } = DEFAULT_POLLING,
): Promise<{ ok: boolean; messages: string[] }> {
	const deadline = deps.now() + timeoutMs;
	let running: string | undefined;
	for (;;) {
		const health = await deps.health();
		if (health?.status === "ok") {
			running = namedCommit(health);
			if (!running) {
				return {
					ok: true,
					messages: [
						`::warning::${environment}'s commit is unknown, so this run can't tell whether ${target} is deployed. Testing whatever is running.`,
					],
				};
			}
			if (running === target || deps.includesTarget(running)) {
				return {
					ok: true,
					messages: [`${environment} is running ${running}.`],
				};
			}
		}
		if (deps.now() >= deadline) break;
		await deps.sleep(intervalMs);
	}
	return {
		ok: false,
		messages: [
			running
				? `::error::${environment} is still running ${running}: the deploy did not happen (waited for ${target}).`
				: `::error::${environment}'s /health never became healthy.`,
		],
	};
}

export async function runCli(args: string[], polling = DEFAULT_POLLING) {
	const [baseUrl, environment, branch] = args;
	if (!baseUrl || !environment || !branch) {
		throw new Error(
			"Usage: wait-for-deploy <base-url> <environment> <deploy-branch>",
		);
	}
	const cwd = resolveRepoRoot();
	const git = (...args: string[]) =>
		execFileSync("git", args, { cwd, encoding: "utf-8", stdio: "pipe" }).trim();
	const head = () => {
		git(
			"fetch",
			"-q",
			"origin",
			`+refs/heads/${branch}:refs/remotes/origin/${branch}`,
		);
		return git("rev-parse", `origin/${branch}`);
	};
	// A manual run has no pushed commit: it waits for the branch's head.
	const target =
		process.env.GITHUB_EVENT_NAME === "workflow_dispatch"
			? head()
			: process.env.GITHUB_SHA;
	if (!target) throw new Error("GITHUB_SHA is not set");
	const deps: WaitDeps = {
		health: () => fetchHealth(`${baseUrl}/health`),
		includesTarget: (running) => {
			try {
				const tip = head();
				// Each throws unless the first is an ancestor of the second.
				git("merge-base", "--is-ancestor", target, running);
				git("merge-base", "--is-ancestor", running, tip);
				return true;
			} catch {
				return false;
			}
		},
		now: Date.now,
		sleep: (ms) => {
			console.log("Waiting for the deploy...");
			return new Promise((done) => setTimeout(done, ms));
		},
	};
	return waitForDeploy(environment, target, deps, polling);
}

if (isEntryPoint(import.meta.url)) {
	runCli(process.argv.slice(2)).then(
		({ ok, messages }) => {
			console.log(messages.join("\n"));
			process.exitCode = ok ? 0 : 1;
		},
		(error: Error) => {
			console.error(`::error::${error.message}`);
			process.exitCode = 1;
		},
	);
}
