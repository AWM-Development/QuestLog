import type { CookieSerializeOptions } from "@fastify/cookie";
import type { Database } from "@questlog/core/db/index.js";
import type { PassphraseGeneration } from "@questlog/core/services/oauth-passphrase.service.js";
import {
	WEB_SESSION_TTL_MS,
	webSessionService,
} from "@questlog/core/services/web-session.service.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AttemptLimiter } from "../lib/attempt-limiter.js";
import { clientKey } from "../lib/client-address.js";
import { timingSafeStringEqual } from "../lib/passphrase.js";
import { requireBearerToken } from "./mcp-http.routes.js";
import { baseUrl } from "./mcp-oauth.view.js";

const SESSION_COOKIE = "questlog_session";
const READ_METHODS = new Set(["GET", "HEAD"]);

const signInBodySchema = z.object({ passphrase: z.string() });

function cookieOptions(request: FastifyRequest): CookieSerializeOptions {
	return {
		httpOnly: true,
		sameSite: "strict",
		path: "/",
		secure: request.protocol === "https",
	};
}

function setSessionCookie(
	request: FastifyRequest,
	reply: FastifyReply,
	secret: string,
) {
	reply.setCookie(SESSION_COOKIE, secret, {
		...cookieOptions(request),
		maxAge: WEB_SESSION_TTL_MS / 1000,
	});
}

/** The request's live session and its secret, or null. */
async function currentSession(
	db: Database,
	passphraseGeneration: PassphraseGeneration,
	request: FastifyRequest,
) {
	const secret = request.cookies[SESSION_COOKIE];
	if (!secret) return null;
	const session = await webSessionService.check(
		db,
		await passphraseGeneration(),
		secret,
	);
	return session && { ...session, secret };
}

/** A missing `Origin` is refused too. */
export function hasOwnOrigin(request: FastifyRequest) {
	return request.headers.origin === baseUrl(request);
}

export function sendForeignOrigin(reply: FastifyReply) {
	return reply.status(403).send({ error: "foreign_origin" });
}

/**
 * Lets a request through with a bearer token or a website session
 * (Docs/implementation-notes.d/T-223.md). As a `preHandler`, resolves to the
 * reply whenever one was sent.
 */
export async function requireSignIn(
	db: Database,
	passphraseGeneration: PassphraseGeneration,
	request: FastifyRequest,
	reply: FastifyReply,
) {
	if (request.headers.authorization !== undefined) {
		return requireBearerToken(db, passphraseGeneration, request, reply);
	}
	const session = await currentSession(db, passphraseGeneration, request);
	// No credentials at all from here: this sends the bearer scheme's 401.
	if (!session)
		return requireBearerToken(db, passphraseGeneration, request, reply);
	if (!READ_METHODS.has(request.method) && !hasOwnOrigin(request)) {
		return sendForeignOrigin(reply);
	}
	if (session.renewed) setSessionCookie(request, reply, session.secret);
}

export interface WebAuthRouteOptions {
	db: Database;
	/** Falsy = server misconfigured; sign-in answers 500. */
	accessPassphrase?: string;
	signInLimiter: AttemptLimiter;
	passphraseGeneration: PassphraseGeneration;
}

export function registerWebAuthRoutes(
	app: FastifyInstance,
	{
		db,
		accessPassphrase,
		signInLimiter,
		passphraseGeneration,
	}: WebAuthRouteOptions,
) {
	app.post("/api/auth/sign-in", async (request, reply) => {
		if (!hasOwnOrigin(request)) return sendForeignOrigin(reply);

		const parsed = signInBodySchema.safeParse(request.body);
		if (!parsed.success) {
			return reply.status(400).send({ error: "invalid_request" });
		}

		const client = clientKey(request);
		// No `await` from here to `recordFailure`, so concurrent requests are counted one at a time.
		const retryAfter = signInLimiter.retryAfterSeconds(client);
		if (retryAfter > 0) {
			return reply
				.status(429)
				.header("retry-after", retryAfter)
				.send({ error: "too_many_attempts" });
		}
		if (!accessPassphrase) {
			return reply.status(500).send({ error: "server_error" });
		}
		if (!timingSafeStringEqual(parsed.data.passphrase, accessPassphrase)) {
			signInLimiter.recordFailure(client);
			return reply.status(401).send({ error: "incorrect_passphrase" });
		}

		signInLimiter.clear(client);
		const { secret } = await webSessionService.create(
			db,
			await passphraseGeneration(),
		);
		setSessionCookie(request, reply, secret);
		return { signedIn: true };
	});

	app.post("/api/auth/sign-out", async (request, reply) => {
		if (!hasOwnOrigin(request)) return sendForeignOrigin(reply);

		const secret = request.cookies[SESSION_COOKIE];
		if (secret) await webSessionService.delete(db, secret);
		reply.clearCookie(SESSION_COOKIE, cookieOptions(request));
		return { signedIn: false };
	});

	app.get("/api/auth/session", async (request, reply) => {
		const session = await currentSession(db, passphraseGeneration, request);
		if (session?.renewed) setSessionCookie(request, reply, session.secret);
		return { signedIn: session !== null };
	});
}
