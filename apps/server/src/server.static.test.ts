import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestDb } from "@questlog/core/db/test-helpers.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./server.js";

const { db, close } = createTestDb();

const INDEX = "<!doctype html><title>built site</title>";
const SCRIPT = "console.log('built');";

let webRoot: string;
let withSite: ReturnType<typeof buildApp>;
let withoutSite: ReturnType<typeof buildApp>;

beforeAll(async () => {
	webRoot = mkdtempSync(join(tmpdir(), "questlog-web-"));
	mkdirSync(join(webRoot, "assets"));
	writeFileSync(join(webRoot, "index.html"), INDEX);
	writeFileSync(join(webRoot, "assets/index-abc123.js"), SCRIPT);
	withSite = buildApp({ db, webRoot });
	withoutSite = buildApp({ db });
	await Promise.all([withSite.ready(), withoutSite.ready()]);
});

afterAll(async () => {
	await Promise.all([withSite.close(), withoutSite.close()]);
	rmSync(webRoot, { recursive: true, force: true });
	await close();
});

describe("serving the built site", () => {
	it.each([
		"/",
		"/index.html",
		"/sign-in",
		"/sign-in?next=%2Fcampaigns",
		"/campaigns",
		"/campaign/123/sources",
		// Shares a prefix with an API address without being under it.
		"/tokens",
		"/apiary",
	])("answers GET %s with the site, never cached", async (url) => {
		const response = await withSite.inject({ method: "GET", url });
		expect(response.statusCode).toBe(200);
		expect(response.body).toBe(INDEX);
		expect(response.headers["content-type"]).toContain("text/html");
		expect(response.headers["cache-control"]).toBe("no-cache");
	});

	it("answers HEAD on a page address", async () => {
		const response = await withSite.inject({
			method: "HEAD",
			url: "/campaigns",
		});
		expect(response.statusCode).toBe(200);
		expect(response.headers["content-type"]).toContain("text/html");
	});

	it("serves a hashed asset that may be cached for good", async () => {
		const response = await withSite.inject({
			method: "GET",
			url: "/assets/index-abc123.js",
		});
		expect(response.statusCode).toBe(200);
		expect(response.body).toBe(SCRIPT);
		expect(response.headers["cache-control"]).toBe(
			"public, max-age=31536000, immutable",
		);
	});

	it.each([
		["GET", "/api"],
		["GET", "/api/nope"],
		["GET", "/api/nope?x=1"],
		["GET", "/api/auth/nope"],
		["GET", "/trpc"],
		["GET", "/trpc/nope"],
		["GET", "/trpc/a/b"],
		["GET", "/mcp"],
		["GET", "/mcp/nope"],
		["GET", "/.well-known/nope"],
		["GET", "/.well-known/oauth-authorization-server"],
		["GET", "/authorize"],
		["GET", "/authorize/nope"],
		["GET", "/token"],
		["GET", "/token/nope"],
		["GET", "/register"],
		["GET", "/register/nope"],
		["GET", "/assets/missing.js"],
		["GET", "/health"],
		["HEAD", "/api/nope"],
		["POST", "/campaigns"],
		["POST", "/"],
		["PUT", "/campaigns"],
		["DELETE", "/sign-in"],
	] as const)(
		"%s %s answers as it does without the site",
		async (method, url) => {
			const [served, plain] = await Promise.all([
				withSite.inject({ method, url }),
				withoutSite.inject({ method, url }),
			]);
			expect(served.statusCode).toBe(plain.statusCode);
			expect(served.body).toBe(plain.body);
			expect(served.body).not.toContain(INDEX);
		},
	);

	it("serves no page without a built site", async () => {
		const response = await withoutSite.inject({
			method: "GET",
			url: "/campaigns",
		});
		expect(response.statusCode).toBe(404);
	});
});
