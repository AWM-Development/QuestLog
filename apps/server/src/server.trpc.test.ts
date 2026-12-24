import {
	createAccessToken,
	createTestDb,
} from "@questlog/core/db/test-helpers.js";
import { conversationService } from "@questlog/core/services/conversation.service.js";
import { createMemoryStorage } from "@questlog/core/services/storage.service.js";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { appRouter } from "./routers/_app.js";
import { buildApp } from "./server.js";

const { db, close } = createTestDb();
const app = buildApp({ db, storage: createMemoryStorage() });

// Read from the router itself, so a newly added router or procedure is
// covered here without anyone remembering to list it.
const procedures = Object.entries(appRouter._def.procedures).map(
	([path, procedure]) => ({
		path,
		method:
			(procedure as unknown as { _def: { type: string } })._def.type === "query"
				? ("GET" as const)
				: ("POST" as const),
	}),
);

function call(
	{ path, method }: { path: string; method: "GET" | "POST" },
	{ token, input = {} }: { token?: string; input?: unknown } = {},
) {
	const authorization = token ? { authorization: `Bearer ${token}` } : {};
	return method === "GET"
		? app.inject({ method, url: `/trpc/${path}`, headers: authorization })
		: app.inject({
				method,
				url: `/trpc/${path}`,
				headers: { "content-type": "application/json", ...authorization },
				payload: { json: input },
			});
}

beforeAll(async () => {
	await app.ready();
});

afterAll(async () => {
	await app.close();
	await close();
});

describe("/trpc bearer token", () => {
	it("covers every mounted router", () => {
		const covered = new Set(procedures.map(({ path }) => path.split(".")[0]));
		expect([...covered].sort()).toEqual(
			Object.keys(appRouter._def.record).sort(),
		);
	});

	it.each(procedures)("$path rejects a missing token", async (procedure) => {
		const response = await call(procedure);
		expect(response.statusCode).toBe(401);
		expect(response.json()).toEqual({ error: "invalid_token" });
	});

	it.each(procedures)("$path rejects an unknown token", async (procedure) => {
		const response = await call(procedure, { token: "not-a-real-token" });
		expect(response.statusCode).toBe(401);
	});

	it("rejects a batched call", async () => {
		const response = await app.inject({
			method: "GET",
			url: "/trpc/campaign.list,campaign.list?batch=1",
		});
		expect(response.statusCode).toBe(401);
	});

	it("rejects a batch long enough to reach the path length limit", async () => {
		const path = Array(100).fill("comment.list").join(",");
		const response = await app.inject({
			method: "GET",
			url: `/trpc/${path}?batch=1`,
		});
		expect(response.statusCode).toBe(401);
	});

	it("does not run the procedure behind a rejected call", async () => {
		const chat = vi.spyOn(conversationService, "chat");
		const name = `rejected-${crypto.randomUUID()}`;

		await call(
			{ path: "campaign.create", method: "POST" },
			{ input: { name, theme: "fantasy" } },
		);
		await call(
			{ path: "conversation.chat", method: "POST" },
			{
				input: {
					campaignId: crypto.randomUUID(),
					conversationId: crypto.randomUUID(),
					query: "hello",
				},
			},
		);

		const rows = await db.execute(
			sql`SELECT id FROM campaigns WHERE name = ${name}`,
		);
		expect(rows).toHaveLength(0);
		expect(chat).not.toHaveBeenCalled();
		chat.mockRestore();
	});

	it("does not run the procedure when the reply is sent asynchronously", async () => {
		const chat = vi
			.spyOn(conversationService, "chat")
			.mockRejectedValue(new Error("should not be called"));
		const slowReplyApp = buildApp({ db, storage: createMemoryStorage() });
		slowReplyApp.addHook("onSend", async () => {
			await new Promise((resolve) => setTimeout(resolve, 5));
		});

		const response = await slowReplyApp.inject({
			method: "POST",
			url: "/trpc/conversation.chat",
			headers: { "content-type": "application/json" },
			payload: {
				json: {
					campaignId: crypto.randomUUID(),
					conversationId: crypto.randomUUID(),
					query: "hello",
				},
			},
		});

		expect(response.statusCode).toBe(401);
		expect(chat).not.toHaveBeenCalled();
		chat.mockRestore();
		await slowReplyApp.close();
	});

	it("accepts a valid token", async () => {
		const response = await call(
			{ path: "campaign.list", method: "GET" },
			{ token: await createAccessToken(db) },
		);
		expect(response.statusCode).toBe(200);
	});
});
