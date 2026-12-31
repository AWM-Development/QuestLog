import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveRepoRoot } from "./guard-utils.js";

const NAME = "questlog-made-up-package";
const TARBALL = `/${NAME}/-/${NAME}-1.0.0.tgz`;

const settings = JSON.parse(
	readFileSync(join(resolveRepoRoot(), ".claude/settings.json"), "utf8"),
) as { env?: Record<string, string> };

describe("npx for a package that isn't installed", () => {
	let dir: string;
	let registry: Server;
	let url: string;
	let requests: string[];

	beforeEach(async () => {
		dir = mkdtempSync(join(tmpdir(), "npx-fetch-"));
		requests = [];
		// The tarball address answers 404, so nothing can ever be run.
		registry = createServer((req, res) => {
			requests.push(req.url ?? "");
			if (req.url !== `/${NAME}`) {
				res.statusCode = 404;
				res.end();
				return;
			}
			res.setHeader("content-type", "application/json");
			res.end(
				JSON.stringify({
					name: NAME,
					"dist-tags": { latest: "1.0.0" },
					versions: {
						"1.0.0": {
							name: NAME,
							version: "1.0.0",
							bin: { [NAME]: "cli.js" },
							dist: { tarball: `${url}${TARBALL}` },
						},
					},
				}),
			);
		});
		await new Promise<void>((done) => registry.listen(0, "127.0.0.1", done));
		url = `http://127.0.0.1:${(registry.address() as AddressInfo).port}`;
	});

	afterEach(() => {
		registry.closeAllConnections();
		registry.close();
		rmSync(dir, { recursive: true, force: true });
	});

	// Asynchronous, since a blocked event loop couldn't serve the registry.
	const npx = (extra: Record<string, string> = {}) => {
		// The shell running the tests may already have the setting, or a proxy.
		const inherited = Object.entries(process.env).filter(
			([key]) => !/^(npm_config_yes|(npm_config_)?(https?_)?proxy)$/i.test(key),
		);
		const child = spawn("npx", [NAME], {
			cwd: dir,
			env: {
				...Object.fromEntries(inherited),
				...extra,
				npm_config_registry: url,
				npm_config_cache: join(dir, "cache"),
				npm_config_fetch_retries: "0",
				npm_config_update_notifier: "false",
			},
			stdio: "ignore",
		});
		return new Promise<number | null>((done, fail) => {
			child.on("error", fail);
			child.on("close", done);
		});
	};

	it("is refused, without a download, under the session settings", async () => {
		expect(await npx(settings.env)).not.toBe(0);
		expect(requests).toContain(`/${NAME}`);
		expect(requests).not.toContain(TARBALL);
	}, 60_000);

	it("downloads it without them, so the check above can fail", async () => {
		await npx();
		expect(requests).toContain(TARBALL);
	}, 60_000);
});
