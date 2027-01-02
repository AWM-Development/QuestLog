import { execFileSync } from "node:child_process";
import {
	mkdtempSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createScratchTestDb } from "@questlog/core/db/scratch-test-db.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const packageDir = fileURLToPath(new URL("..", import.meta.url));

describe("the built compendium:load command", () => {
	let root: string;
	let scratch: Awaited<ReturnType<typeof createScratchTestDb>>;

	beforeAll(async () => {
		// Resolved, so that a symlinked tmpdir (macOS) can't fail the entry check.
		root = realpathSync(mkdtempSync(join(tmpdir(), "questlog-compendium-")));
		execFileSync(process.execPath, ["scripts/build.mjs", join(root, "dist")], {
			cwd: packageDir,
		});
		// The bundle leaves its npm packages external and is ESM.
		symlinkSync(join(packageDir, "node_modules"), join(root, "node_modules"));
		writeFileSync(join(root, "package.json"), '{ "type": "module" }');
		scratch = await createScratchTestDb();
	}, 60_000);

	afterAll(async () => {
		await scratch?.drop();
		rmSync(root, { recursive: true, force: true });
	});

	it("loads the library into a migrated database", async () => {
		const output = execFileSync(
			process.execPath,
			[join(root, "dist/compendium/load.js")],
			{
				cwd: root,
				env: {
					...process.env,
					DATABASE_URL: scratch.url,
					VOYAGE_API_KEY: "",
				},
				encoding: "utf8",
				timeout: 60_000,
			},
		);

		expect(output).toContain("584 entries saved without an index");
		const [row] = await scratch.client.unsafe<{ count: number }[]>(
			"SELECT count(*)::int AS count FROM rule_entries",
		);
		expect(row?.count).toBe(584);
	}, 90_000);
});
