import { spawnSync } from "node:child_process";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const root = resolve(__dirname, "../../..");
const runGuard = join(root, ".github/actions/checkout-guard-base/run-guard.sh");

describe("run-guard.sh", () => {
	let dir = "";
	const base = () => join(dir, "base");
	const head = () => join(dir, "head");

	const write = (path: string, content: string) => {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, content);
		chmodSync(path, 0o755);
	};
	/** A copy whose ci-run.sh knows `guards` and says which copy ran. */
	const copy = (at: string, label: string, guards: string) => {
		write(
			join(at, "scripts/ci-run.sh"),
			`#!/bin/bash
if [ "$1" = "--has" ]; then [[ " ${guards} " == *" $2 "* ]]; exit; fi
echo "${label} $1 $GUARD_REPO_ROOT"
`,
		);
		mkdirSync(join(at, "node_modules"), { recursive: true });
	};
	const run = (name: string, baseDir: string | undefined = base()) =>
		spawnSync("bash", [runGuard, name], {
			encoding: "utf-8",
			env: {
				...process.env,
				GITHUB_WORKSPACE: head(),
				GUARD_BASE_DIR: baseDir ?? "",
			},
		});

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "run-guard-"));
		copy(head(), "head", "gate new");
	});
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	it("runs the base copy against the PR's tree", () => {
		copy(base(), "base", "gate");
		expect(run("gate").stdout).toBe(`base gate ${head()}\n`);
	});

	it("runs the PR's copy of a guard the base doesn't have yet", () => {
		copy(base(), "base", "gate");
		expect(run("new").stdout).toContain(`head new ${head()}`);
	});

	it("runs the PR's copy when the base predates ci-run.sh", () => {
		mkdirSync(base());
		expect(run("gate").stdout).toContain(`head gate ${head()}`);
	});

	it("fails when the base copy was never set up", () => {
		const result = run("gate", "");
		expect(result.status).not.toBe(0);
		expect(result.stdout).toBe("");
	});
});

describe("ci-run.sh", () => {
	const script = join(root, "scripts/ci-run.sh");
	const has = (name: string) =>
		spawnSync("bash", [script, "--has", name]).status;

	it.each([
		"gate",
		"scope",
		"report",
		"red-check",
		"human-list",
		"duplicate",
		"boundary",
	])("knows %s", (name) => expect(has(name)).toBe(0));

	describe("duplicate", () => {
		let bin = "";
		beforeEach(() => {
			bin = mkdtempSync(join(tmpdir(), "stub-pnpm-"));
			writeFileSync(join(bin, "pnpm"), '#!/bin/bash\necho "ran $*"\n');
			chmodSync(join(bin, "pnpm"), 0o755);
		});
		afterEach(() => rmSync(bin, { recursive: true, force: true }));
		const duplicate = (base: string) =>
			spawnSync("bash", [script, "duplicate"], {
				encoding: "utf-8",
				env: {
					...process.env,
					PATH: `${bin}:${process.env.PATH}`,
					BASE_BRANCH: base,
				},
			});

		it("runs on a PR into develop", () => {
			expect(duplicate("develop").stdout).toContain(
				"run duplicate-guard origin/develop",
			);
		});

		it("is skipped on a release PR into main", () => {
			const result = duplicate("main");
			expect(result.status).toBe(0);
			expect(result.stdout).not.toContain("ran ");
			expect(result.stdout).toContain("skipped");
		});
	});

	it("rejects a guard it doesn't know", () => {
		expect(has("nope")).toBe(1);
		expect(spawnSync("bash", [script, "nope"]).status).not.toBe(0);
	});
});
