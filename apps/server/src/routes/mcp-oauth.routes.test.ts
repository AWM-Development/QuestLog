import { createHash, randomBytes } from "node:crypto";
import { createTestDb } from "@questlog/core/db/test-helpers.js";
import { sql } from "drizzle-orm";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "vitest";
import { buildApp } from "../server.js";

const { db, close } = createTestDb();
const ACCESS_PASSPHRASE = "test-passphrase-123";
const app = buildApp({ db, accessPassphrase: ACCESS_PASSPHRASE });

beforeAll(async () => {
	await app.ready();
});

afterAll(async () => {
	await app.close();
	await close();
});

beforeEach(async () => {
	await db.execute(sql`BEGIN`);
});

afterEach(async () => {
	await db.execute(sql`ROLLBACK`);
});

const REDIRECT_URI = "https://claude.ai/api/mcp/callback";
// `inject` sends `host: localhost:80` over http.
const OWN_ORIGIN = "http://localhost:80";
const RESOURCE = `${OWN_ORIGIN}/mcp`;
const OTHER_RESOURCE = "https://attacker.example.com/mcp";

function makePkcePair() {
	const codeVerifier = randomBytes(32).toString("base64url");
	const codeChallenge = createHash("sha256")
		.update(codeVerifier)
		.digest("base64url");
	return { codeVerifier, codeChallenge };
}

async function registerClient() {
	const response = await app.inject({
		method: "POST",
		url: "/register",
		payload: { redirect_uris: [REDIRECT_URI] },
	});
	return response.json().client_id as string;
}

function authorizeQuery(params: {
	clientId: string;
	codeChallenge: string;
	state?: string;
}) {
	const query = new URLSearchParams({
		response_type: "code",
		client_id: params.clientId,
		redirect_uri: REDIRECT_URI,
		code_challenge: params.codeChallenge,
		code_challenge_method: "S256",
		resource: RESOURCE,
		...(params.state ? { state: params.state } : {}),
	});
	return `/authorize?${query.toString()}`;
}

async function completeAuthorization(params: {
	clientId: string;
	codeChallenge: string;
	passphrase: string;
	state?: string;
	resource?: string;
}) {
	return app.inject({
		method: "POST",
		url: "/authorize",
		headers: {
			"content-type": "application/x-www-form-urlencoded",
			origin: OWN_ORIGIN,
		},
		payload: new URLSearchParams({
			response_type: "code",
			client_id: params.clientId,
			redirect_uri: REDIRECT_URI,
			code_challenge: params.codeChallenge,
			code_challenge_method: "S256",
			resource: params.resource ?? RESOURCE,
			passphrase: params.passphrase,
			...(params.state ? { state: params.state } : {}),
		}).toString(),
	});
}

describe("mcp-oauth routes", () => {
	describe("GET /.well-known/oauth-authorization-server", () => {
		it("advertises the authorize/token/register endpoints and PKCE S256 support", async () => {
			const response = await app.inject({
				method: "GET",
				url: "/.well-known/oauth-authorization-server",
			});

			expect(response.statusCode).toBe(200);
			const body = response.json();
			expect(body.authorization_endpoint).toMatch(/\/authorize$/);
			expect(body.token_endpoint).toMatch(/\/token$/);
			expect(body.registration_endpoint).toMatch(/\/register$/);
			expect(body.grant_types_supported).toEqual(
				expect.arrayContaining(["authorization_code", "refresh_token"]),
			);
			expect(body.code_challenge_methods_supported).toEqual(["S256"]);
		});

		it("advertises https:// endpoints when reached via a TLS-terminating proxy's X-Forwarded-Proto header", async () => {
			// Regression coverage for server.ts's trustProxy option — see
			// IMPLEMENTATION_NOTES.md § T-034 for why this is required.
			const response = await app.inject({
				method: "GET",
				url: "/.well-known/oauth-authorization-server",
				headers: { "x-forwarded-proto": "https" },
			});

			expect(response.statusCode).toBe(200);
			const body = response.json();
			expect(body.issuer).toMatch(/^https:\/\//);
			expect(body.authorization_endpoint).toMatch(/^https:\/\//);
			expect(body.registration_endpoint).toMatch(/^https:\/\//);
			expect(body.token_endpoint).toMatch(/^https:\/\//);
		});
	});

	describe("POST /register", () => {
		it("registers a public client and returns a generated client_id", async () => {
			const response = await app.inject({
				method: "POST",
				url: "/register",
				payload: { redirect_uris: [REDIRECT_URI] },
			});

			expect(response.statusCode).toBe(201);
			const body = response.json();
			expect(body.client_id).toBeDefined();
			expect(body.token_endpoint_auth_method).toBe("none");
		});
	});

	describe("full authorization code flow", () => {
		it("registers, authorizes with the correct passphrase, and exchanges the code for tokens", async () => {
			const clientId = await registerClient();
			const { codeVerifier, codeChallenge } = makePkcePair();

			const getResponse = await app.inject({
				method: "GET",
				url: authorizeQuery({ clientId, codeChallenge, state: "xyz" }),
			});
			expect(getResponse.statusCode).toBe(200);
			expect(getResponse.headers["content-type"]).toMatch(/text\/html/);

			const postResponse = await completeAuthorization({
				clientId,
				codeChallenge,
				passphrase: ACCESS_PASSPHRASE,
				state: "xyz",
			});
			expect(postResponse.statusCode).toBe(302);
			const location = new URL(postResponse.headers.location as string);
			expect(location.origin + location.pathname).toBe(REDIRECT_URI);
			const code = location.searchParams.get("code");
			expect(code).toBeTruthy();
			expect(location.searchParams.get("state")).toBe("xyz");

			const tokenResponse = await app.inject({
				method: "POST",
				url: "/token",
				headers: { "content-type": "application/x-www-form-urlencoded" },
				payload: new URLSearchParams({
					grant_type: "authorization_code",
					code: code as string,
					client_id: clientId,
					code_verifier: codeVerifier,
					resource: RESOURCE,
				}).toString(),
			});

			expect(tokenResponse.statusCode).toBe(200);
			const tokenBody = tokenResponse.json();
			expect(tokenBody.access_token).toBeTruthy();
			expect(tokenBody.refresh_token).toBeTruthy();
			expect(tokenBody.token_type).toBe("Bearer");
		});
	});

	describe("wrong passphrase", () => {
		it("is rejected at /authorize and issues no code", async () => {
			const clientId = await registerClient();
			const { codeChallenge } = makePkcePair();

			const response = await completeAuthorization({
				clientId,
				codeChallenge,
				passphrase: "not-the-passphrase",
			});

			expect(response.statusCode).not.toBe(302);
			expect(response.headers.location).toBeUndefined();
		});

		it("is rejected without a 500 even when its length differs from the real passphrase (guards a naive constant-time-compare regression)", async () => {
			const clientId = await registerClient();
			const { codeChallenge } = makePkcePair();

			const response = await completeAuthorization({
				clientId,
				codeChallenge,
				passphrase: "short",
			});

			expect(response.statusCode).toBe(401);
			expect(response.headers.location).toBeUndefined();
		});
	});

	describe("resource parameter", () => {
		it("is rejected at /authorize when it names another server, and no code is stored", async () => {
			const clientId = await registerClient();
			const { codeChallenge } = makePkcePair();

			const response = await completeAuthorization({
				clientId,
				codeChallenge,
				passphrase: ACCESS_PASSPHRASE,
				resource: OTHER_RESOURCE,
			});

			expect(response.statusCode).toBe(400);
			expect(response.json().error).toBe("invalid_target");
			expect(response.headers.location).toBeUndefined();
			const stored = await db.execute(
				sql`SELECT 1 FROM mcp_oauth_codes WHERE client_id = ${clientId}`,
			);
			expect([...stored]).toHaveLength(0);
		});

		it("is rejected at /token when it names another server, even if the code was stored with it", async () => {
			const clientId = await registerClient();
			const { codeVerifier, codeChallenge } = makePkcePair();
			const rawCode = "other-resource-route-test-code";
			const hashedCode = createHash("sha256").update(rawCode).digest("hex");
			await db.execute(sql`
				INSERT INTO mcp_oauth_codes (code, client_id, code_challenge, resource, expires_at, used)
				VALUES (${hashedCode}, ${clientId}, ${codeChallenge}, ${OTHER_RESOURCE}, now() + interval '1 minute', false)
			`);

			const response = await app.inject({
				method: "POST",
				url: "/token",
				headers: { "content-type": "application/x-www-form-urlencoded" },
				payload: new URLSearchParams({
					grant_type: "authorization_code",
					code: rawCode,
					client_id: clientId,
					code_verifier: codeVerifier,
					resource: OTHER_RESOURCE,
				}).toString(),
			});

			expect(response.statusCode).toBe(400);
			expect(response.json().error).toBe("invalid_target");
		});
	});

	describe("POST /token", () => {
		it("rejects a code whose code_verifier doesn't match the original code_challenge", async () => {
			const clientId = await registerClient();
			const { codeChallenge } = makePkcePair();
			const postResponse = await completeAuthorization({
				clientId,
				codeChallenge,
				passphrase: ACCESS_PASSPHRASE,
			});
			const code = new URL(
				postResponse.headers.location as string,
			).searchParams.get("code");

			const tokenResponse = await app.inject({
				method: "POST",
				url: "/token",
				headers: { "content-type": "application/x-www-form-urlencoded" },
				payload: new URLSearchParams({
					grant_type: "authorization_code",
					code: code as string,
					client_id: clientId,
					code_verifier: "wrong-verifier",
					resource: RESOURCE,
				}).toString(),
			});

			expect(tokenResponse.statusCode).toBe(400);
			expect(tokenResponse.json().error).toBe("invalid_grant");
		});

		it("rejects a used authorization code redeemed a second time", async () => {
			const clientId = await registerClient();
			const { codeVerifier, codeChallenge } = makePkcePair();
			const postResponse = await completeAuthorization({
				clientId,
				codeChallenge,
				passphrase: ACCESS_PASSPHRASE,
			});
			const code = new URL(
				postResponse.headers.location as string,
			).searchParams.get("code") as string;

			const exchangePayload = new URLSearchParams({
				grant_type: "authorization_code",
				code,
				client_id: clientId,
				code_verifier: codeVerifier,
				resource: RESOURCE,
			}).toString();

			const first = await app.inject({
				method: "POST",
				url: "/token",
				headers: { "content-type": "application/x-www-form-urlencoded" },
				payload: exchangePayload,
			});
			expect(first.statusCode).toBe(200);

			const second = await app.inject({
				method: "POST",
				url: "/token",
				headers: { "content-type": "application/x-www-form-urlencoded" },
				payload: exchangePayload,
			});
			expect(second.statusCode).toBe(400);
			expect(second.json().error).toBe("invalid_grant");
		});

		it("rejects an expired authorization code", async () => {
			const clientId = await registerClient();
			const { codeVerifier, codeChallenge } = makePkcePair();
			const rawCode = "expired-route-test-code";
			const hashedCode = createHash("sha256").update(rawCode).digest("hex");
			await db.execute(sql`
				INSERT INTO mcp_oauth_codes (code, client_id, code_challenge, resource, expires_at, used)
				VALUES (${hashedCode}, ${clientId}, ${codeChallenge}, ${RESOURCE}, now() - interval '1 minute', false)
			`);

			const tokenResponse = await app.inject({
				method: "POST",
				url: "/token",
				headers: { "content-type": "application/x-www-form-urlencoded" },
				payload: new URLSearchParams({
					grant_type: "authorization_code",
					code: rawCode,
					client_id: clientId,
					code_verifier: codeVerifier,
					resource: RESOURCE,
				}).toString(),
			});

			expect(tokenResponse.statusCode).toBe(400);
			expect(tokenResponse.json().error).toBe("invalid_grant");
		});

		it("refresh_token grant issues a new access token and rotates the refresh token", async () => {
			const clientId = await registerClient();
			const { codeVerifier, codeChallenge } = makePkcePair();
			const postResponse = await completeAuthorization({
				clientId,
				codeChallenge,
				passphrase: ACCESS_PASSPHRASE,
			});
			const code = new URL(
				postResponse.headers.location as string,
			).searchParams.get("code") as string;

			const tokenResponse = await app.inject({
				method: "POST",
				url: "/token",
				headers: { "content-type": "application/x-www-form-urlencoded" },
				payload: new URLSearchParams({
					grant_type: "authorization_code",
					code,
					client_id: clientId,
					code_verifier: codeVerifier,
					resource: RESOURCE,
				}).toString(),
			});
			const firstTokens = tokenResponse.json();

			const refreshResponse = await app.inject({
				method: "POST",
				url: "/token",
				headers: { "content-type": "application/x-www-form-urlencoded" },
				payload: new URLSearchParams({
					grant_type: "refresh_token",
					refresh_token: firstTokens.refresh_token,
					client_id: clientId,
				}).toString(),
			});

			expect(refreshResponse.statusCode).toBe(200);
			const refreshedTokens = refreshResponse.json();
			expect(refreshedTokens.access_token).not.toBe(firstTokens.access_token);
			expect(refreshedTokens.refresh_token).not.toBe(firstTokens.refresh_token);

			const reuseResponse = await app.inject({
				method: "POST",
				url: "/token",
				headers: { "content-type": "application/x-www-form-urlencoded" },
				payload: new URLSearchParams({
					grant_type: "refresh_token",
					refresh_token: firstTokens.refresh_token,
					client_id: clientId,
				}).toString(),
			});
			expect(reuseResponse.statusCode).toBe(400);
		});
	});
});

describe("POST /authorize attempt limit", () => {
	const MINUTE = 60 * 1000;
	const MESSAGE = "Too many attempts. Please try again later.";
	const clock = { now: 0 };
	let limited: ReturnType<typeof buildApp>;
	let clientId: string;

	beforeEach(async () => {
		clock.now = 0;
		limited = buildApp({
			db,
			accessPassphrase: ACCESS_PASSPHRASE,
			signInClock: () => clock.now,
		});
		await limited.ready();
		clientId = await registerClient();
	});

	afterEach(async () => {
		await limited.close();
	});

	function attempt({
		passphrase = "not-the-passphrase",
		client = "203.0.113.1",
		headers = { "fly-client-ip": client } as Record<string, string>,
		remoteAddress = "127.0.0.1",
		id = clientId,
		codeChallenge = makePkcePair().codeChallenge,
		origin = OWN_ORIGIN as string | null,
	} = {}) {
		return limited.inject({
			method: "POST",
			url: "/authorize",
			remoteAddress,
			headers: {
				"content-type": "application/x-www-form-urlencoded",
				...(origin ? { origin } : {}),
				...headers,
			},
			payload: new URLSearchParams({
				response_type: "code",
				client_id: id,
				redirect_uri: REDIRECT_URI,
				code_challenge: codeChallenge,
				code_challenge_method: "S256",
				resource: RESOURCE,
				passphrase,
			}).toString(),
		});
	}

	async function fail(times: number, options?: Parameters<typeof attempt>[0]) {
		for (let i = 0; i < times; i++) {
			expect((await attempt(options)).statusCode).toBe(401);
		}
	}

	const correct = { passphrase: ACCESS_PASSPHRASE };

	it.each([
		["a foreign", "https://evil.example"],
		["a missing", null],
	])("refuses %s Origin without counting the attempt", async (_, origin) => {
		for (let i = 0; i < 11; i++) {
			const response = await attempt({ origin });
			expect(response.statusCode).toBe(403);
			expect(response.json()).toEqual({ error: "foreign_origin" });
		}

		const right = await attempt({ ...correct, origin });
		expect(right.statusCode).toBe(403);
		expect(right.headers.location).toBeUndefined();
		const stored = await db.execute(
			sql`SELECT 1 FROM mcp_oauth_codes WHERE client_id = ${clientId}`,
		);
		expect([...stored]).toHaveLength(0);

		expect((await attempt(correct)).statusCode).toBe(302);
	});

	it("returns 429 with Retry-After and the form after 10 wrong passphrases, including for the right one", async () => {
		await fail(10);

		for (const options of [undefined, correct]) {
			const response = await attempt(options);
			expect(response.statusCode).toBe(429);
			expect(response.headers["retry-after"]).toBe("900");
			expect(response.headers["content-type"]).toMatch(/text\/html/);
			expect(response.body).toContain(MESSAGE);
			expect(response.body).toContain('name="passphrase"');
			expect(response.headers.location).toBeUndefined();
		}
	});

	it("accepts the passphrase again once the window has passed", async () => {
		await fail(10);
		clock.now = 15 * MINUTE;
		expect((await attempt(correct)).statusCode).toBe(302);
	});

	it("clears the count after a correct passphrase", async () => {
		await fail(9);
		expect((await attempt(correct)).statusCode).toBe(302);
		await fail(10);
		expect((await attempt()).statusCode).toBe(429);
	});

	it("counts two clients separately", async () => {
		await fail(10);
		const other = { ...correct, client: "203.0.113.2" };
		expect((await attempt(other)).statusCode).toBe(302);
		expect((await attempt()).statusCode).toBe(429);
	});

	it("keeps the same count when X-Forwarded-For differs", async () => {
		const forwarded = (i: number) => ({
			headers: { "x-forwarded-for": `198.51.100.${i}` },
		});
		for (let i = 0; i < 10; i++) await fail(1, forwarded(i));
		expect((await attempt(forwarded(10))).statusCode).toBe(429);
	});

	it("uses the socket address when Fly-Client-IP is absent", async () => {
		const direct = { headers: {}, remoteAddress: "192.0.2.1" };
		await fail(10, direct);
		expect((await attempt(direct)).statusCode).toBe(429);
		const other = { ...direct, ...correct, remoteAddress: "192.0.2.2" };
		expect((await attempt(other)).statusCode).toBe(302);
	});

	it("uses the socket address when Fly-Client-IP is empty", async () => {
		const empty = { client: "", remoteAddress: "192.0.2.1" };
		await fail(10, empty);
		expect((await attempt(empty)).statusCode).toBe(429);
		const other = { ...empty, ...correct, remoteAddress: "192.0.2.2" };
		expect((await attempt(other)).statusCode).toBe(302);
	});

	it("shares a count between IPv6 addresses in one /64", async () => {
		await fail(10, { client: "2001:db8:1:2::1" });
		for (const client of [
			"2001:DB8:1:2:ffff:ffff:ffff:ffff",
			"2001:0db8:0001:0002:0000:0000:0000:0009",
		]) {
			expect((await attempt({ ...correct, client })).statusCode).toBe(429);
		}
	});

	it("counts different IPv6 /64 prefixes separately", async () => {
		await fail(10, { client: "2001:db8::1" });
		const sameShortened = { ...correct, client: "2001:db8:0:0:1::" };
		expect((await attempt(sameShortened)).statusCode).toBe(429);
		const other = { ...correct, client: "2001:db8:0:1::1" };
		expect((await attempt(other)).statusCode).toBe(302);
	});

	it("counts an IPv4-mapped address as the IPv4 address", async () => {
		await fail(5, { client: "::ffff:203.0.113.7" });
		await fail(5, { client: "::ffff:cb00:7107" });
		const plain = { ...correct, client: "203.0.113.7" };
		expect((await attempt(plain)).statusCode).toBe(429);
		const other = { ...correct, client: "::ffff:203.0.113.8" };
		expect((await attempt(other)).statusCode).toBe(302);
	});

	it("does not extend the wait when retried while limited", async () => {
		await fail(10);
		clock.now = 10 * MINUTE;
		const retry = await attempt();
		expect(retry.statusCode).toBe(429);
		expect(retry.headers["retry-after"]).toBe("300");
		clock.now = 15 * MINUTE;
		expect((await attempt(correct)).statusCode).toBe(302);
	});

	it("counts an unknown client_id with the same responses", async () => {
		const unknown = { ...correct, id: "unknown-client" };
		await fail(10, unknown);
		expect((await attempt(unknown)).statusCode).toBe(429);
	});

	it("holds the limit for requests sent at the same time", async () => {
		const responses = await Promise.all(
			Array.from({ length: 15 }, () => attempt()),
		);
		const statuses = responses.map((r) => r.statusCode).sort();
		expect(statuses).toEqual([...Array(10).fill(401), ...Array(5).fill(429)]);
	});

	it("applies the total cap across clients", async () => {
		for (let i = 0; i < 100; i++) {
			await fail(1, { client: `10.0.0.${i}` });
		}
		const response = await attempt({ ...correct, client: "203.0.113.9" });
		expect(response.statusCode).toBe(429);
		expect(response.headers["retry-after"]).toBe("3600");
		expect(response.body).toContain(MESSAGE);
	});

	it("keeps a separate count for each app instance", async () => {
		await fail(10);
		const response = await completeAuthorization({
			clientId,
			codeChallenge: makePkcePair().codeChallenge,
			passphrase: ACCESS_PASSPHRASE,
		});
		expect(response.statusCode).toBe(302);
	});

	it("completes sign-in and token exchange after some wrong passphrases", async () => {
		const { codeVerifier, codeChallenge } = makePkcePair();
		await fail(3);
		const signIn = await attempt({ ...correct, codeChallenge });
		expect(signIn.statusCode).toBe(302);
		const code = new URL(signIn.headers.location as string).searchParams.get(
			"code",
		) as string;

		const token = await limited.inject({
			method: "POST",
			url: "/token",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			payload: new URLSearchParams({
				grant_type: "authorization_code",
				code,
				client_id: clientId,
				code_verifier: codeVerifier,
				resource: RESOURCE,
			}).toString(),
		});
		expect(token.statusCode).toBe(200);
	});
});
