import { randomUUID } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { Database } from "@questlog/core/db/index.js";
import { mcpOauthService } from "@questlog/core/services/mcp-oauth.service.js";
import type { PassphraseGeneration } from "@questlog/core/services/oauth-passphrase.service.js";
import type { StorageProvider } from "@questlog/core/services/storage.service.js";
import { createMcpServer } from "@questlog/mcp/server.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { MCP_PATH, baseUrl, mcpResourceUrl } from "./mcp-oauth.view.js";

const SESSION_ID_HEADER = "mcp-session-id";

function protectedResourceMetadataUrl(request: {
	protocol: string;
	headers: { host?: string };
}) {
	return `${baseUrl(request)}/.well-known/oauth-protected-resource`;
}

/** 401 + WWW-Authenticate per the MCP Authorization spec's discovery flow (RFC 9728 §5.1). */
function sendUnauthorized(request: FastifyRequest, reply: FastifyReply) {
	return reply
		.status(401)
		.header(
			"WWW-Authenticate",
			`Bearer error="invalid_token", resource_metadata="${protectedResourceMetadataUrl(request)}"`,
		)
		.send({ error: "invalid_token" });
}

/** Exported for reuse by other routes that share this same bearer-token scheme (T-092: upload, conversation-stream). */
export async function requireBearerToken(
	db: Database,
	passphraseGeneration: PassphraseGeneration,
	request: FastifyRequest,
	reply: FastifyReply,
) {
	const authHeader = request.headers.authorization;
	const [type, token] = (authHeader ?? "").split(" ");
	if (type?.toLowerCase() !== "bearer" || !token) {
		// Returned, not just called: Fastify only skips the handler for certain
		// when an async hook resolves to the reply it sent.
		return sendUnauthorized(request, reply);
	}

	const validated = await mcpOauthService.validateAccessToken(
		db,
		await passphraseGeneration(),
		token,
	);
	if (!validated) {
		return sendUnauthorized(request, reply);
	}
}

/** Resolves the transport for an established session, or sends 400 if the session id is missing/unknown. */
function requireSession(
	request: FastifyRequest,
	reply: FastifyReply,
	transports: Map<string, StreamableHTTPServerTransport>,
) {
	const sessionId = request.headers[SESSION_ID_HEADER] as string | undefined;
	const transport = sessionId ? transports.get(sessionId) : undefined;
	if (!transport) {
		reply.status(400).send("Invalid or missing session ID");
	}
	return transport;
}

export interface McpHttpRouteOptions {
	db: Database;
	storage: StorageProvider;
	/** See `CreateMcpServerOptions.testCard`. */
	testCard?: boolean;
	passphraseGeneration: PassphraseGeneration;
}

/** Mounts the protected `/mcp` Streamable HTTP transport, gated by T-029's bearer-token validation. */
export function registerMcpHttpRoutes(
	app: FastifyInstance,
	{ db, storage, testCard, passphraseGeneration }: McpHttpRouteOptions,
) {
	app.get("/.well-known/oauth-protected-resource", async (request) => {
		return {
			resource: mcpResourceUrl(request),
			authorization_servers: [baseUrl(request)],
			bearer_methods_supported: ["header"],
		};
	});

	app.register(async (scope) => {
		// Session-scoped transports, keyed by the ID StreamableHTTPServerTransport
		// assigns on `initialize` — same shape as the SDK's own reference stateful
		// example (examples/server/simpleStreamableHttp.js), adapted to Fastify.
		const transports = new Map<string, StreamableHTTPServerTransport>();

		scope.addHook("preHandler", (request, reply) =>
			requireBearerToken(db, passphraseGeneration, request, reply),
		);

		scope.post(MCP_PATH, async (request, reply) => {
			const sessionId = request.headers[SESSION_ID_HEADER] as
				| string
				| undefined;
			let transport = sessionId ? transports.get(sessionId) : undefined;

			if (!transport) {
				if (sessionId) {
					reply.status(404).send({
						jsonrpc: "2.0",
						error: { code: -32001, message: "Session not found" },
						id: null,
					});
					return;
				}
				if (!isInitializeRequest(request.body)) {
					reply.status(400).send({
						jsonrpc: "2.0",
						error: {
							code: -32000,
							message: "Bad Request: No valid session ID provided",
						},
						id: null,
					});
					return;
				}

				const created: StreamableHTTPServerTransport =
					new StreamableHTTPServerTransport({
						sessionIdGenerator: () => randomUUID(),
						onsessioninitialized: (newSessionId) => {
							transports.set(newSessionId, created);
						},
					});
				created.onclose = () => {
					const sid = created.sessionId;
					if (sid) transports.delete(sid);
				};
				transport = created;

				const server = createMcpServer({ db, storage, testCard });
				await server.connect(transport);
			}

			await transport.handleRequest(request.raw, reply.raw, request.body);
		});

		scope.get(MCP_PATH, async (request, reply) => {
			const transport = requireSession(request, reply, transports);
			if (!transport) return;
			await transport.handleRequest(request.raw, reply.raw);
		});

		scope.delete(MCP_PATH, async (request, reply) => {
			const transport = requireSession(request, reply, transports);
			if (!transport) return;
			await transport.handleRequest(request.raw, reply.raw);
		});
	});
}
