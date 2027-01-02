import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/sdk/types.js";
import {
	createAccessToken,
	createTestDb,
} from "@questlog/core/db/test-helpers.js";
import { hashSecret } from "@questlog/core/lib/secrets.js";
import { oauthPassphraseService } from "@questlog/core/services/oauth-passphrase.service.js";
import { createMemoryStorage } from "@questlog/core/services/storage.service.js";
import { makePkcePair } from "@questlog/shared/testing/mcp-verification.js";
import { sql } from "drizzle-orm";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { buildApp } from "../server.js";

const { db, close } = createTestDb();

const PASSPHRASE = "test-passphrase-123";
const HOST = "questlog.test";
const ORIGIN = `http://${HOST}`;
// Without a `host` header, `inject` sends `localhost:80`.
const INJECT_ORIGIN = "http://localhost:80";
const COOKIE = "questlog_session";
const DAY = 24 * 60 * 60 * 1000;
const START = new Date("2030-01-01T00:00:00Z").getTime();

let app: ReturnType<typeof buildApp>;

function setup(
	options: Partial<Parameters<typeof buildApp>[0]> = {
		accessPassphrase: PASSPHRASE,
	},
) {
	return buildApp({ db, storage: createMemoryStorage(), ...options });
}

beforeEach(async () => {
	// Only the date: the database driver needs real timers.
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(START);
	await db.execute(sql`BEGIN`);
	app = setup();
});

afterEach(async () => {
	await app.close();
	await db.execute(sql`ROLLBACK`);
	vi.useRealTimers();
});

afterAll(async () => {
	await close();
});

function signIn(
	passphrase: string = PASSPHRASE,
	headers: Record<string, string> = {},
	origin: string | null = ORIGIN,
) {
	return app.inject({
		method: "POST",
		url: "/api/auth/sign-in",
		headers: { host: HOST, ...(origin ? { origin } : {}), ...headers },
		payload: { passphrase },
	});
}

async function sessionCookie() {
	const response = await signIn();
	const cookie = response.cookies.find(({ name }) => name === COOKIE);
	if (!cookie) throw new Error("sign-in set no cookie");
	return `${COOKIE}=${cookie.value}`;
}

function status(cookie?: string) {
	return app.inject({
		method: "GET",
		url: "/api/auth/session",
		headers: { host: HOST, ...(cookie ? { cookie } : {}) },
	});
}

function signOut(cookie: string, origin: string | null = ORIGIN) {
	return app.inject({
		method: "POST",
		url: "/api/auth/sign-out",
		headers: { host: HOST, cookie, ...(origin ? { origin } : {}) },
	});
}

function createCampaign(headers: Record<string, string>) {
	return app.inject({
		method: "POST",
		url: "/trpc/campaign.create",
		headers: { host: HOST, ...headers },
		payload: { json: { name: "Web Auth", theme: "fantasy" } },
	});
}

function listCampaigns(headers: Record<string, string>) {
	return app.inject({
		method: "GET",
		url: "/trpc/campaign.list",
		headers: { host: HOST, ...headers },
	});
}

describe("POST /api/auth/sign-in", () => {
	it("sets an HttpOnly, SameSite=Strict cookie that lasts 30 days", async () => {
		const response = await signIn();

		expect(response.statusCode).toBe(200);
		expect(response.json()).toEqual({ signedIn: true });
		expect(response.cookies).toEqual([
			expect.objectContaining({
				name: COOKIE,
				httpOnly: true,
				sameSite: "Strict",
				path: "/",
				maxAge: 30 * 24 * 60 * 60,
			}),
		]);
		expect(response.cookies[0]).not.toHaveProperty("secure");
	});

	it("marks the cookie Secure behind HTTPS", async () => {
		const response = await signIn(
			PASSPHRASE,
			{ "x-forwarded-proto": "https" },
			`https://${HOST}`,
		);
		expect(response.cookies[0]).toHaveProperty("secure", true);
	});

	it("refuses a wrong passphrase without a cookie", async () => {
		const response = await signIn("not-the-passphrase");

		expect(response.statusCode).toBe(401);
		expect(response.json()).toEqual({ error: "incorrect_passphrase" });
		expect(response.cookies).toEqual([]);
	});

	it("refuses a body without a passphrase", async () => {
		const response = await app.inject({
			method: "POST",
			url: "/api/auth/sign-in",
			headers: { origin: INJECT_ORIGIN },
			payload: {},
		});
		expect(response.statusCode).toBe(400);
	});

	it("answers 500 when no passphrase is configured", async () => {
		const original = process.env.MCP_ACCESS_PASSPHRASE;
		// biome-ignore lint/performance/noDelete: assigning undefined stores the string "undefined".
		delete process.env.MCP_ACCESS_PASSPHRASE;
		const unconfigured = setup({});
		try {
			const response = await unconfigured.inject({
				method: "POST",
				url: "/api/auth/sign-in",
				headers: { origin: INJECT_ORIGIN },
				payload: { passphrase: "anything" },
			});
			expect(response.statusCode).toBe(500);
		} finally {
			if (original !== undefined) {
				process.env.MCP_ACCESS_PASSPHRASE = original;
			}
			await unconfigured.close();
		}
	});

	it("answers the 11th wrong passphrase with 429, and then the right one too", async () => {
		for (let i = 0; i < 10; i++) {
			expect((await signIn("wrong")).statusCode).toBe(401);
		}

		for (const passphrase of ["wrong", PASSPHRASE]) {
			const response = await signIn(passphrase);
			expect(response.statusCode).toBe(429);
			expect(response.headers["retry-after"]).toBe("900");
			expect(response.cookies).toEqual([]);
		}
	});

	it("clears the count after a correct passphrase", async () => {
		for (let i = 0; i < 9; i++) await signIn("wrong");
		await signIn();
		for (let i = 0; i < 10; i++) {
			expect((await signIn("wrong")).statusCode).toBe(401);
		}
	});

	it.each([
		["a foreign", "https://evil.example"],
		["a missing", null],
	])("refuses %s Origin without counting the attempt", async (_, origin) => {
		for (let i = 0; i < 11; i++) {
			const response = await signIn("wrong", {}, origin);
			expect(response.statusCode).toBe(403);
			expect(response.json()).toEqual({ error: "foreign_origin" });
		}

		const right = await signIn(PASSPHRASE, {}, origin);
		expect(right.statusCode).toBe(403);
		expect(right.cookies).toEqual([]);

		expect((await signIn()).statusCode).toBe(200);
	});

	it("shares its count with POST /authorize", async () => {
		for (let i = 0; i < 10; i++) await signIn("wrong");

		const response = await app.inject({
			method: "POST",
			url: "/authorize",
			headers: {
				host: HOST,
				origin: ORIGIN,
				"content-type": "application/x-www-form-urlencoded",
			},
			payload: new URLSearchParams({
				response_type: "code",
				client_id: "unknown",
				redirect_uri: "https://claude.ai/api/mcp/callback",
				code_challenge: "challenge",
				code_challenge_method: "S256",
				resource: `${ORIGIN}/mcp`,
				passphrase: PASSPHRASE,
			}).toString(),
		});
		expect(response.statusCode).toBe(429);
	});
});

describe("GET /api/auth/session", () => {
	it("says whether the caller is signed in", async () => {
		expect((await status()).json()).toEqual({ signedIn: false });
		expect((await status(`${COOKIE}=unknown`)).json()).toEqual({
			signedIn: false,
		});

		const response = await status(await sessionCookie());
		expect(response.statusCode).toBe(200);
		expect(response.json()).toEqual({ signedIn: true });
	});

	it("says signed out once 30 days have passed", async () => {
		const cookie = await sessionCookie();
		vi.setSystemTime(START + 30 * DAY);

		expect((await status(cookie)).json()).toEqual({ signedIn: false });
		expect((await listCampaigns({ cookie })).statusCode).toBe(401);
	});

	it("renews the cookie at most once a day", async () => {
		const cookie = await sessionCookie();

		vi.setSystemTime(START + DAY);
		expect((await status(cookie)).cookies).toEqual([]);

		vi.setSystemTime(START + DAY + 1);
		expect((await status(cookie)).cookies).toEqual([
			expect.objectContaining({ name: COOKIE, maxAge: 30 * 24 * 60 * 60 }),
		]);
		expect((await status(cookie)).cookies).toEqual([]);

		// Past the first expiry, so only the renewal keeps it alive.
		vi.setSystemTime(START + 30 * DAY);
		expect((await status(cookie)).json()).toEqual({ signedIn: true });
	});
});

describe("POST /api/auth/sign-out", () => {
	it("ends the session at once and clears the cookie", async () => {
		const cookie = await sessionCookie();

		const response = await signOut(cookie);

		expect(response.statusCode).toBe(200);
		expect(response.cookies).toEqual([
			expect.objectContaining({ name: COOKIE, value: "" }),
		]);
		expect((await status(cookie)).json()).toEqual({ signedIn: false });
		expect((await listCampaigns({ cookie })).statusCode).toBe(401);
	});

	it.each([
		["a foreign", "https://evil.example"],
		["a missing", null],
	])("refuses %s Origin and keeps the session", async (_, origin) => {
		const cookie = await sessionCookie();

		const response = await signOut(cookie, origin);

		expect(response.statusCode).toBe(403);
		expect(response.cookies).toEqual([]);
		expect((await status(cookie)).json()).toEqual({ signedIn: true });
	});
});

describe("a session cookie on protected routes", () => {
	it("reads without an Origin and writes with the site's own", async () => {
		const cookie = await sessionCookie();

		expect((await listCampaigns({ cookie })).statusCode).toBe(200);
		expect((await createCampaign({ cookie, origin: ORIGIN })).statusCode).toBe(
			200,
		);
	});

	it("sets the cookie again on /trpc when the session is renewed", async () => {
		const cookie = await sessionCookie();
		vi.setSystemTime(START + DAY + 1);

		const response = await listCampaigns({ cookie });

		expect(response.statusCode).toBe(200);
		expect(response.cookies).toEqual([
			expect.objectContaining({ name: COOKIE, maxAge: 30 * 24 * 60 * 60 }),
		]);
	});

	it.each([
		["a foreign", { origin: "https://evil.example" }],
		["another scheme's", { origin: `https://${HOST}` }],
		["a missing", {}],
	])("refuses a change with %s Origin", async (_, headers) => {
		const cookie = await sessionCookie();

		const response = await createCampaign({ cookie, ...headers });

		expect(response.statusCode).toBe(403);
		expect(response.json()).toEqual({ error: "foreign_origin" });
		const rows = await db.execute(
			sql`SELECT id FROM campaigns WHERE name = 'Web Auth'`,
		);
		expect(rows).toHaveLength(0);
	});

	it.each([
		`/api/campaigns/${crypto.randomUUID()}/sources/upload`,
		`/api/conversation/${crypto.randomUUID()}/stream`,
	])("refuses a foreign Origin on %s", async (url) => {
		const cookie = await sessionCookie();

		const response = await app.inject({
			method: "POST",
			url,
			headers: { host: HOST, cookie, origin: "https://evil.example" },
			payload: {},
		});

		expect(response.statusCode).toBe(403);
	});

	it("is ignored when the request has an Authorization header", async () => {
		const cookie = await sessionCookie();

		const bad = await listCampaigns({
			cookie,
			authorization: "Bearer not-a-real-token",
		});
		expect(bad.statusCode).toBe(401);

		const token = await createAccessToken(db);
		const good = await createCampaign({
			cookie,
			authorization: `Bearer ${token}`,
		});
		expect(good.statusCode).toBe(200);
	});

	it("is refused by /mcp", async () => {
		const cookie = await sessionCookie();

		const response = await app.inject({
			method: "POST",
			url: "/mcp",
			headers: { host: HOST, cookie, origin: ORIGIN },
			payload: {
				jsonrpc: "2.0",
				id: 1,
				method: "initialize",
				params: {
					protocolVersion: LATEST_PROTOCOL_VERSION,
					capabilities: {},
					clientInfo: { name: "web-auth-test", version: "0.0.0" },
				},
			},
		});

		expect(response.statusCode).toBe(401);
		expect(response.headers["www-authenticate"]).toContain(
			"resource_metadata=",
		);
	});
});

// Each restart with another passphrase runs hashes that are slow on purpose.
describe("sign-ins and the server's passphrase", { timeout: 30_000 }, () => {
	const NEXT_PASSPHRASE = "next-passphrase-456";
	const REDIRECT_URI = "https://claude.ai/api/mcp/callback";
	const RESOURCE = `${ORIGIN}/mcp`;

	/** Replaces the app with another one on the same database. */
	async function restart(accessPassphrase: string = PASSPHRASE) {
		await app.close();
		app = setup({ accessPassphrase });
	}

	function postForm(url: string, fields: Record<string, string>) {
		return app.inject({
			method: "POST",
			url,
			headers: {
				host: HOST,
				origin: ORIGIN,
				"content-type": "application/x-www-form-urlencoded",
			},
			payload: new URLSearchParams(fields).toString(),
		});
	}

	async function authorize(passphrase: string = PASSPHRASE) {
		const registered = await app.inject({
			method: "POST",
			url: "/register",
			payload: { redirect_uris: [REDIRECT_URI] },
		});
		const clientId: string = registered.json().client_id;
		const { codeVerifier, codeChallenge } = makePkcePair();
		const response = await postForm("/authorize", {
			response_type: "code",
			client_id: clientId,
			redirect_uri: REDIRECT_URI,
			code_challenge: codeChallenge,
			code_challenge_method: "S256",
			resource: RESOURCE,
			passphrase,
		});
		const location = new URL(response.headers.location as string);
		return {
			grant_type: "authorization_code",
			code: location.searchParams.get("code") as string,
			client_id: clientId,
			code_verifier: codeVerifier,
			resource: RESOURCE,
		};
	}

	/** Every kind of credential one sign-in of each sort leaves behind. */
	async function signInEverywhere(passphrase: string = PASSPHRASE) {
		const signedIn = await signIn(passphrase);
		const secret = signedIn.cookies.find(({ name }) => name === COOKIE)?.value;
		const grant = await authorize(passphrase);
		const tokens = (await postForm("/token", grant)).json();
		return {
			cookie: `${COOKIE}=${secret}`,
			authorization: `Bearer ${tokens.access_token}`,
			refresh: {
				grant_type: "refresh_token",
				refresh_token: tokens.refresh_token as string,
				client_id: grant.client_id,
			},
			unusedCode: await authorize(passphrase),
		};
	}

	async function expectAccepted(
		held: Awaited<ReturnType<typeof signInEverywhere>>,
	) {
		expect((await status(held.cookie)).json()).toEqual({ signedIn: true });
		expect((await listCampaigns({ cookie: held.cookie })).statusCode).toBe(200);
		expect(
			(await listCampaigns({ authorization: held.authorization })).statusCode,
		).toBe(200);
		expect((await postForm("/token", held.refresh)).statusCode).toBe(200);
		expect((await postForm("/token", held.unusedCode)).statusCode).toBe(200);
	}

	it("accepts only sign-ins made under the current passphrase", async () => {
		const held = await signInEverywhere();

		await restart(NEXT_PASSPHRASE);

		expect((await status(held.cookie)).json()).toEqual({ signedIn: false });
		expect((await listCampaigns({ cookie: held.cookie })).statusCode).toBe(401);
		for (const url of ["/trpc/campaign.list", "/mcp"]) {
			const response = await app.inject({
				method: url === "/mcp" ? "POST" : "GET",
				url,
				headers: { host: HOST, authorization: held.authorization },
			});
			expect(response.statusCode).toBe(401);
		}
		for (const grant of [held.refresh, held.unusedCode]) {
			const response = await postForm("/token", grant);
			expect(response.statusCode).toBe(400);
			expect(response.json().error).toBe("invalid_grant");
		}

		await expectAccepted(await signInEverywhere(NEXT_PASSPHRASE));
	});

	it("keeps every sign-in across a restart with the same passphrase", async () => {
		const held = await signInEverywhere();

		await restart();

		await expectAccepted(held);
	});

	it("takes a row written with no number as made under the first passphrase", async () => {
		await signIn();
		await db.execute(sql`
			INSERT INTO web_sessions (secret_hash, expires_at)
			VALUES (${hashSecret("unnumbered")}, ${new Date(START + DAY).toISOString()})
		`);
		const cookie = `${COOKIE}=unnumbered`;
		expect((await status(cookie)).json()).toEqual({ signedIn: true });

		await restart(NEXT_PASSPHRASE);

		expect((await status(cookie)).json()).toEqual({ signedIn: false });
	});

	it("records the passphrase when the server starts", async () => {
		await app.ready();
		const before = await oauthPassphraseService.latestGeneration(db);

		await restart(NEXT_PASSPHRASE);
		await app.ready();

		expect(await oauthPassphraseService.latestGeneration(db)).toBe(before + 1);
	});

	it("starts when recording fails, and tries again on the next request", async () => {
		const record = vi
			.spyOn(oauthPassphraseService, "currentGeneration")
			.mockRejectedValueOnce(new Error("database unavailable"));
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await app.ready();
			expect(log).toHaveBeenCalledOnce();

			expect((await signIn()).statusCode).toBe(200);
			expect(record).toHaveBeenCalledTimes(2);
		} finally {
			record.mockRestore();
			log.mockRestore();
		}
	});
});
