import { execFileSync, spawn } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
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
	let tarball: Buffer | undefined;

	beforeEach(async () => {
		dir = mkdtempSync(join(tmpdir(), "npx-fetch-"));
		requests = [];
		// Unless a test builds a package, the tarball address answers 404.
		tarball = undefined;
		registry = createServer((req, res) => {
			requests.push(req.url ?? "");
			if (req.url === TARBALL && tarball) {
				res.end(tarball);
				return;
			}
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
			([key]) =>
				!/^(npm_config_(yes|cache)|(npm_config_)?(https?_)?proxy)$/i.test(key),
		);
		const child = spawn("npx", [NAME], {
			cwd: dir,
			env: {
				...Object.fromEntries(inherited),
				// The ordinary npm cache is then <dir>/.npm.
				HOME: dir,
				npm_config_registry: url,
				npm_config_fetch_retries: "0",
				npm_config_update_notifier: "false",
				...extra,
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

	// A harmless package whose command only writes the file MARKER names.
	const buildPackage = () => {
		const source = join(dir, "source", "package");
		mkdirSync(source, { recursive: true });
		writeFileSync(
			join(source, "package.json"),
			JSON.stringify({
				name: NAME,
				version: "1.0.0",
				bin: { [NAME]: "cli.js" },
			}),
		);
		writeFileSync(
			join(source, "cli.js"),
			'#!/usr/bin/env node\nrequire("node:fs").writeFileSync(process.env.MARKER, "ran");\n',
		);
		const file = join(dir, "package.tgz");
		execFileSync("tar", ["-czf", file, "-C", join(dir, "source"), "package"]);
		tarball = readFileSync(file);
	};

	const runTwice = async (env: Record<string, string> = {}) => {
		buildPackage();
		const marker = join(dir, "marker");
		expect(await npx({ npm_config_yes: "true", MARKER: marker })).toBe(0);
		expect(existsSync(marker)).toBe(true);
		rmSync(marker);
		const status = await npx({ ...env, MARKER: marker });
		return { status, ran: existsSync(marker) };
	};

	it("uses a cache of its own under the session settings", async () => {
		const { status, ran } = await runTwice(settings.env);
		expect(status).not.toBe(0);
		expect(ran).toBe(false);
	}, 60_000);

	it("uses the ordinary cache without that setting, so the check above can fail", async () => {
		const { status, ran } = await runTwice({
			npm_config_yes: "false",
		});
		expect(status).toBe(0);
		expect(ran).toBe(true);
	}, 60_000);
});
