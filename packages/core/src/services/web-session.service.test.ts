import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { webSessions } from "../db/schema/index.js";
import { createTestDb } from "../db/test-helpers.js";
import { hashSecret } from "../lib/secrets.js";
import { webSessionService } from "./web-session.service.js";

const { db, close } = createTestDb();

const DAY = 24 * 60 * 60 * 1000;
const start = new Date("2030-01-01T00:00:00Z");
const later = (ms: number) => new Date(start.getTime() + ms);

beforeEach(async () => {
	await db.execute(sql`BEGIN`);
});

afterEach(async () => {
	await db.execute(sql`ROLLBACK`);
});

afterAll(async () => {
	await close();
});

describe("webSessionService", () => {
	it("creates a 30-day session and stores only a hash of its secret", async () => {
		const { secret, expiresAt } = await webSessionService.create(db, start);

		expect(expiresAt).toEqual(later(30 * DAY));
		const rows = await db.select().from(webSessions);
		expect(rows.map((row) => row.secretHash)).toEqual([hashSecret(secret)]);
	});

	it("rejects an unknown secret", async () => {
		await webSessionService.create(db, start);
		expect(await webSessionService.check(db, "unknown", start)).toBeNull();
	});

	it("expires at 30 days", async () => {
		const first = await webSessionService.create(db, start);
		const second = await webSessionService.create(db, start);

		expect(
			await webSessionService.check(db, first.secret, later(30 * DAY - 1)),
		).not.toBeNull();
		expect(
			await webSessionService.check(db, second.secret, later(30 * DAY)),
		).toBeNull();
	});

	it("renews on use at most once a day", async () => {
		const { secret } = await webSessionService.create(db, start);

		expect(await webSessionService.check(db, secret, later(DAY))).toEqual({
			expiresAt: later(30 * DAY),
			renewed: false,
		});
		expect(await webSessionService.check(db, secret, later(DAY + 1))).toEqual({
			expiresAt: later(31 * DAY + 1),
			renewed: true,
		});
		expect(await webSessionService.check(db, secret, later(2 * DAY))).toEqual({
			expiresAt: later(31 * DAY + 1),
			renewed: false,
		});
	});

	it("deletes one session and leaves the others", async () => {
		const gone = await webSessionService.create(db, start);
		const kept = await webSessionService.create(db, start);

		await webSessionService.delete(db, gone.secret);

		expect(await webSessionService.check(db, gone.secret, start)).toBeNull();
		expect(
			await webSessionService.check(db, kept.secret, start),
		).not.toBeNull();
	});

	it("deletes expired rows when a session is created", async () => {
		await webSessionService.create(db, start);
		const { secret } = await webSessionService.create(db, later(30 * DAY));

		const rows = await db.select().from(webSessions);
		expect(rows.map((row) => row.secretHash)).toEqual([hashSecret(secret)]);
	});
});
