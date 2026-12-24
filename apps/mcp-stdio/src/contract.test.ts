import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
	REGENERATE_HINT,
	readSnapshot,
	serializeContract,
} from "@questlog/mcp/contract/snapshot.js";
import { describe, expect, it } from "vitest";

describe("MCP contract over stdio", () => {
	it("serves the committed contract from the real entry point", async () => {
		const uploads = mkdtempSync(join(tmpdir(), "questlog-contract-"));
		const client = new Client({ name: "contract-test", version: "0.0.0" });
		try {
			await client.connect(
				new StdioClientTransport({
					command: process.execPath,
					args: ["--import", "tsx", "src/main.ts"],
					cwd: fileURLToPath(new URL("..", import.meta.url)),
					env: { ...process.env, UPLOAD_PATH: uploads } as Record<
						string,
						string
					>,
				}),
			);
			const { tools } = await client.listTools();

			expect(serializeContract(tools), REGENERATE_HINT).toBe(readSnapshot());
		} finally {
			await client.close();
			rmSync(uploads, { recursive: true, force: true });
		}
	}, 30_000);
});
