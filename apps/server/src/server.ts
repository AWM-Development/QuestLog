import { createHash } from "node:crypto";
import { sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import formbody from "@fastify/formbody";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import type { Database } from "@questlog/core/db/index.js";
import { mapDomainError } from "@questlog/core/lib/errors.js";
import { conversationService } from "@questlog/core/services/conversation.service.js";
import {
	type ProcessOptions,
	importService,
} from "@questlog/core/services/import.service.js";
import {
	type PassphraseGeneration,
	oauthPassphraseService,
} from "@questlog/core/services/oauth-passphrase.service.js";
import { sourceService } from "@questlog/core/services/source.service.js";
import {
	type StorageProvider,
	createStorageFromEnv,
	sourceStorageKey,
} from "@questlog/core/services/storage.service.js";
import {
	type FastifyTRPCPluginOptions,
	fastifyTRPCPlugin,
} from "@trpc/server/adapters/fastify";
import Fastify, { type FastifyInstance } from "fastify";
import { createAttemptLimiter } from "./lib/attempt-limiter.js";
import { type AppRouter, appRouter } from "./routers/_app.js";
import {
	conversationStreamBodySchema,
	conversationStreamParamsSchema,
} from "./routers/conversation.schemas.js";
import { registerMcpHttpRoutes } from "./routes/mcp-http.routes.js";
import { registerMcpOauthRoutes } from "./routes/mcp-oauth.routes.js";
import {
	registerWebAuthRoutes,
	requireSignIn,
} from "./routes/web-auth.routes.js";
import { createContextFactory } from "./trpc.js";

/** MIME types accepted for upload, per PRD §4.1 */
const ACCEPTED_MIME_TYPES = new Set([
	"application/pdf",
	"text/markdown",
	"text/x-markdown",
	"text/plain",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

/** How long a start waits for the passphrase to be recorded. */
const RECORD_PASSPHRASE_WAIT_MS = 5000;

/** Map MIME type to a short source type string stored in sources.type */
function mimeToSourceType(mime: string): string {
	const normalized = mime.toLowerCase().split(";")[0]?.trim() ?? mime;
	if (normalized === "application/pdf") return "pdf";
	if (normalized === "text/markdown" || normalized === "text/x-markdown")
		return "markdown";
	if (
		normalized ===
		"application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	)
		return "docx";
	return "text";
}

export interface BuildAppOptions {
	db: Database;
	storage?: StorageProvider;
	/**
	 * Trigger `importService.processSource` after a successful upload (fire-
	 * and-forget — the upload response returns immediately either way).
	 * Default `false` so existing tests (which build the app with no
	 * override) stay mock-only and don't hit the real Voyage API. The real
	 * entrypoint (`main.ts`) sets this `true`.
	 */
	autoProcessUploads?: boolean;
	/** Forwarded to `processSource` when `autoProcessUploads` is set (e.g. to inject a mock `fetchFn` in tests). */
	autoProcessOptions?: ProcessOptions;
	/** Shared passphrase gating the MCP OAuth shim's `/authorize` screen and website sign-in. Defaults to `MCP_ACCESS_PASSPHRASE`; unset in most existing tests, which never hit those routes. */
	accessPassphrase?: string;
	/** Clock for the sign-in attempt limit. Defaults to `Date.now`. */
	signInClock?: () => number;
	/** Folder holding the built website. Without it the app serves the API only. */
	webRoot?: string;
	/** Adds the temporary MCP Apps test card to `/mcp`. */
	testCard?: boolean;
}

/** Addresses that never fall back to the site (Docs/implementation-notes.d/T-224.md). */
const NOT_SITE_ADDRESSES = [
	"/api",
	"/trpc",
	"/mcp",
	"/.well-known",
	"/authorize",
	"/token",
	"/register",
	"/health",
	"/assets",
];

function isSiteAddress(url: string): boolean {
	const path = url.split("?", 1)[0] ?? "";
	return !NOT_SITE_ADDRESSES.some(
		(address) => path === address || path.startsWith(`${address}/`),
	);
}

function serveSite(app: FastifyInstance, webRoot: string) {
	app.register(fastifyStatic, {
		root: webRoot,
		// A route per built file, so unknown addresses still reach the handler below.
		wildcard: false,
		cacheControl: false,
		setHeaders: (reply, filePath) => {
			reply.header(
				"cache-control",
				filePath.includes(`${sep}assets${sep}`)
					? "public, max-age=31536000, immutable"
					: "no-cache",
			);
		},
	});

	app.setNotFoundHandler((request, reply) => {
		const isRead = request.method === "GET" || request.method === "HEAD";
		if (isRead && isSiteAddress(request.url)) {
			return reply.sendFile("index.html");
		}
		// Fastify's own answer, which setting a handler replaces.
		const message = `Route ${request.method}:${request.url} not found`;
		return reply
			.status(404)
			.send({ message, error: "Not Found", statusCode: 404 });
	});
}

/** Postgres SQLSTATE from driver-wrapped errors (42P01 = undefined_table). */
function pgErrorCode(err: unknown): string | undefined {
	if (!err || typeof err !== "object") return undefined;
	const cause = (err as { cause?: unknown }).cause;
	if (!cause || typeof cause !== "object") return undefined;
	const code = (cause as { code?: unknown }).code;
	return typeof code === "string" ? code : undefined;
}

export function buildApp({
	db,
	storage: storageOption,
	autoProcessUploads = false,
	autoProcessOptions,
	accessPassphrase: accessPassphraseOption,
	signInClock,
	webRoot,
	testCard,
}: BuildAppOptions) {
	const storage = storageOption ?? createStorageFromEnv().storage;
	const accessPassphrase =
		accessPassphraseOption ?? process.env.MCP_ACCESS_PASSPHRASE;
	// trustProxy: see IMPLEMENTATION_NOTES.md § T-034 for why this is required.
	// maxParamLength: tRPC batches put every procedure name in one path param; the 100-char default 404s them.
	const app = Fastify({
		trustProxy: true,
		routerOptions: { maxParamLength: 5000 },
	});

	app.register(cors, {
		origin: process.env.CORS_ORIGIN || true,
	});

	app.register(multipart, {
		limits: {
			fileSize: 50 * 1024 * 1024, // 50 MB per PRD §4.1
		},
	});

	app.register(formbody);
	app.register(cookie);
	if (webRoot) serveSite(app, webRoot);

	// Shared by both sign-ins: Docs/implementation-notes.d/T-223.md.
	const signInLimiter = createAttemptLimiter({ now: signInClock });

	let recorded: Promise<number> | undefined;
	// Asked once per start. A failure isn't kept, so the next request tries again.
	const passphraseGeneration: PassphraseGeneration = () => {
		recorded ??= oauthPassphraseService
			.currentGeneration(db, accessPassphrase)
			.catch((error: unknown) => {
				recorded = undefined;
				throw error;
			});
		return recorded;
	};

	const auth = { db, accessPassphrase, signInLimiter, passphraseGeneration };
	registerMcpOauthRoutes(app, auth);
	registerWebAuthRoutes(app, auth);
	registerMcpHttpRoutes(app, { db, storage, testCard, passphraseGeneration });

	// BUILD_COMMIT is replaced with a literal by scripts/build.mjs.
	app.get("/health", async () => {
		return { status: "ok", commit: process.env.BUILD_COMMIT || "unknown" };
	});

	/**
	 * POST /api/campaigns/:campaignId/sources/upload
	 * Multipart form upload — NOT tRPC (tRPC doesn't handle multipart well).
	 * Steps:
	 *   1. Validate campaignId is a UUID
	 *   2. Accept multipart file field
	 *   3. Validate MIME type and size (≤50 MB caught by multipart limits)
	 *   4. Compute SHA-256 hash of file content
	 *   5. Store the file (key: {campaignId}/{sourceId}.{ext})
	 *   6. Create source record via sourceService
	 *   7. Return { source } JSON with status 'pending'
	 */
	app.post<{ Params: { campaignId: string } }>(
		"/api/campaigns/:campaignId/sources/upload",
		// Closes the gap flagged by T-038's security review, resolved via G-017:
		// this write path needs a bearer token or a website session.
		{
			preHandler: (request, reply) =>
				requireSignIn(db, passphraseGeneration, request, reply),
		},
		async (request, reply) => {
			const { campaignId } = request.params;

			// Basic UUID format check
			const uuidPattern =
				/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
			if (!uuidPattern.test(campaignId)) {
				return reply.status(400).send({ error: "Invalid campaignId" });
			}

			let file: Awaited<ReturnType<typeof request.file>>;
			try {
				file = await request.file();
			} catch (err: unknown) {
				// @fastify/multipart errors carry a stable `.code` property —
				// match on that instead of fragile message-string checks.
				const code =
					err instanceof Error
						? (err as Error & { code?: string }).code
						: undefined;
				if (code === "FST_REQ_FILE_TOO_LARGE" || code === "FST_FILES_LIMIT") {
					return reply.status(413).send({ error: "File exceeds 50 MB limit" });
				}
				return reply.status(400).send({ error: "Failed to read file" });
			}

			if (!file) {
				return reply.status(400).send({ error: "No file provided" });
			}

			// Validate MIME type
			const mimeType = file.mimetype.toLowerCase().split(";")[0]?.trim() ?? "";
			if (!ACCEPTED_MIME_TYPES.has(mimeType)) {
				// Drain the stream to avoid connection leaks
				file.file.resume();
				return reply.status(400).send({
					error: `Unsupported file type: ${mimeType}. Accepted: PDF, MD, TXT, DOCX`,
				});
			}

			// Read file content
			const bufferChunks: Buffer[] = [];
			try {
				for await (const chunk of file.file) {
					bufferChunks.push(
						Buffer.isBuffer(chunk)
							? chunk
							: Buffer.from(chunk as string, "utf-8"),
					);
				}
			} catch (err: unknown) {
				const code =
					err instanceof Error
						? (err as Error & { code?: string }).code
						: undefined;
				if (code === "FST_REQ_FILE_TOO_LARGE") {
					return reply.status(413).send({ error: "File exceeds 50 MB limit" });
				}
				throw err;
			}
			const content = Buffer.concat(bufferChunks);

			// Compute SHA-256 hash
			const hash = createHash("sha256").update(content).digest("hex");

			// Create the source record first so we have an ID for the storage key
			const sourceType = mimeToSourceType(mimeType);
			const source = await sourceService.create(db, {
				campaignId,
				name: file.filename,
				type: sourceType,
				mimeType,
				sizeBytes: content.length,
				hash,
			});

			// Store file under {campaignId}/{sourceId}{ext}
			const storageKey = sourceStorageKey(campaignId, source.id, file.filename);
			await storage.saveFile({ storageKey, content });
			await sourceService.setStorageKey(db, source.id, storageKey);

			if (autoProcessUploads) {
				importService
					.processSource(db, storage, source.id, autoProcessOptions)
					.catch((err: unknown) => {
						console.error(
							`[import] Error auto-processing source ${source.id}:`,
							err,
						);
					});
			}

			return reply.send({ source: { ...source, storageKey } });
		},
	);

	/**
	 * POST /api/conversation/:conversationId/stream
	 * SSE endpoint for streaming LLM responses. Uses Server-Sent Events rather
	 * than tRPC subscriptions (avoids WebSocket transport complexity).
	 *
	 * Request body: { campaignId: string, query: string }
	 *
	 * SSE event types:
	 *   - delta:    { text: string }        — incremental text chunk
	 *   - done:     { citations, confidence, usage } — final metadata
	 *   - error:    { message: string }     — error during streaming
	 */
	app.post<{
		Params: { conversationId: string };
		Body: { campaignId: string; query: string };
	}>(
		"/api/conversation/:conversationId/stream",
		// Same auth gap/fix as the upload route above — see its comment.
		{
			preHandler: (request, reply) =>
				requireSignIn(db, passphraseGeneration, request, reply),
		},
		async (request, reply) => {
			const paramsResult = conversationStreamParamsSchema.safeParse(
				request.params,
			);
			if (!paramsResult.success) {
				const msg =
					paramsResult.error.issues[0]?.message ?? "Invalid conversationId";
				return reply.status(400).send({ error: msg });
			}
			const bodyResult = conversationStreamBodySchema.safeParse(request.body);
			if (!bodyResult.success) {
				const msg = bodyResult.error.issues[0]?.message ?? "Invalid body";
				return reply.status(400).send({ error: msg });
			}

			const { conversationId } = paramsResult.data;
			const { campaignId, query } = bodyResult.data;

			// Set SSE headers
			reply.raw.writeHead(200, {
				"Content-Type": "text/event-stream",
				"Cache-Control": "no-cache",
				Connection: "keep-alive",
			});

			/** Send an SSE event. */
			const sendEvent = (event: string, data: unknown) => {
				reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
			};

			try {
				const result = await conversationService.chatStream(
					db,
					{ campaignId, conversationId, query },
					(textDelta) => {
						sendEvent("delta", { text: textDelta });
					},
				);

				sendEvent("done", {
					citations: result.citations,
					confidence: result.confidence,
					usage: result.usage,
				});
			} catch (error) {
				const mapped = mapDomainError(error);
				sendEvent("error", { message: mapped.message, code: mapped.code });
			} finally {
				reply.raw.end();
			}
		},
	);

	// Own scope, so the hook applies to every /trpc route and nothing else.
	app.register(async (scope) => {
		scope.addHook("preHandler", (request, reply) =>
			requireSignIn(db, passphraseGeneration, request, reply),
		);

		scope.register(fastifyTRPCPlugin, {
			prefix: "/trpc",
			trpcOptions: {
				router: appRouter,
				createContext: createContextFactory(db, storage),
			} satisfies FastifyTRPCPluginOptions<AppRouter>["trpcOptions"],
		});
	});

	// So that the number is normally recorded once `/health` answers.
	app.addHook("onReady", async () => {
		if (!accessPassphrase) return;
		const attempt = passphraseGeneration().catch((error: unknown) => {
			console.error("[sign-in] Could not record the passphrase:", error);
		});
		await Promise.race([
			attempt,
			delay(RECORD_PASSPHRASE_WAIT_MS, undefined, { ref: false }),
		]);
	});

	// Drain pending import queue on server startup (fire-and-forget)
	app.addHook("onReady", async () => {
		importService
			.processPendingSources(db, storage)
			.then((count) => {
				if (count > 0) {
					console.log(
						`[import] Processed ${count} pending source(s) on startup.`,
					);
				}
			})
			.catch((err: unknown) => {
				if (pgErrorCode(err) === "42P01") {
					console.error(
						"[import] Startup import queue skipped: database tables missing. Run: pnpm --filter @questlog/server db:migrate (and ensure DATABASE_URL in .env points at that DB).",
					);
					return;
				}
				console.error(
					"[import] Error processing pending sources on startup:",
					err,
				);
			});
	});

	return app;
}
