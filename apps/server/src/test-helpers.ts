import type { Database } from "@questlog/core/db/index.js";
import { createAccessToken } from "@questlog/core/db/test-helpers.js";
import type { buildApp } from "./server.js";

/**
 * Sends a valid bearer token with every `/trpc` request injected into `app`,
 * for router tests that aren't about the token itself. Scoped to `/trpc` so
 * the upload and stream routes' own token tests still see what they send.
 * Call before `app.ready()`: Fastify takes no new hooks after that.
 */
export async function authenticateTrpcRequests(
	app: ReturnType<typeof buildApp>,
	db: Database,
) {
	const token = await createAccessToken(db);
	app.addHook("onRequest", async (request) => {
		if (request.url.startsWith("/trpc/")) {
			request.headers.authorization ??= `Bearer ${token}`;
		}
	});
}
