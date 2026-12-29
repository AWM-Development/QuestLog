import { execFileSync } from "node:child_process";
import {
	cpSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const packageDir = fileURLToPath(new URL("..", import.meta.url));

describe("the built bundle's entry check", () => {
	let root: string;

	beforeAll(() => {
		// Resolved, so that a symlinked tmpdir (macOS) can't fail the space case.
		root = realpathSync(mkdtempSync(join(tmpdir(), "questlog-entry-")));
		const plain = join(root, "plain");
		execFileSync(process.execPath, ["scripts/build.mjs", plain], {
			cwd: packageDir,
		});
		// The bundle leaves its npm packages external and is ESM.
		symlinkSync(join(packageDir, "node_modules"), join(root, "node_modules"));
		writeFileSync(join(root, "package.json"), '{ "type": "module" }');
		cpSync(plain, join(root, "with space"), { recursive: true });
		symlinkSync(plain, join(root, "link"));
	}, 60_000);

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	it.each([
		["a path with a space", "with space"],
		["a symlinked path", "link"],
	])(
		"answers initialize when started from %s",
		async (_case, folder) => {
			const client = new Client({ name: "entry-test", version: "0.0.0" });
			try {
				// connect() is the initialize round trip.
				await client.connect(
					new StdioClientTransport({
						command: process.execPath,
						args: [join(root, folder, "main.js")],
						cwd: root,
						env: {
							...process.env,
							UPLOAD_PATH: join(root, "uploads"),
						} as Record<string, string>,
					}),
				);

				expect(client.getServerVersion()?.name).toBeDefined();
			} finally {
				await client.close();
			}
		},
		30_000,
	);
});
