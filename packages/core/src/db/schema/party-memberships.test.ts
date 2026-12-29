import { readFileSync, readdirSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "../test-helpers.js";
import { campaigns, entities } from "./index.js";
import { partyMemberships } from "./tables.js";

const { db, close } = createTestDb();

afterAll(async () => {
	await close();
});

/** The backfill statement exactly as the migration ships it. */
function backfillStatement(): string {
	const dir = new URL("../migrations/", import.meta.url);
	for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
		const found = readFileSync(new URL(file, dir), "utf8")
			.split("--> statement-breakpoint")
			.find((s) => s.includes('INSERT INTO "party_memberships"'));
		if (found) return found;
	}
	throw new Error("no migration backfills party_memberships");
}

describe("party_memberships table", () => {
	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	async function insertPc() {
		const [campaign] = await db
			.insert(campaigns)
			.values({ name: "Party Schema Campaign", theme: "fantasy" })
			.returning();
		if (!campaign) throw new Error("campaign insert failed");
		const [entity] = await db
			.insert(entities)
			.values({ campaignId: campaign.id, name: "Aria", type: "pc" })
			.returning();
		if (!entity) throw new Error("entity insert failed");
		return { campaignId: campaign.id, entityId: entity.id };
	}

	it("round-trips calendar days as strings, with every optional column null", async () => {
		const ids = await insertPc();

		await db
			.insert(partyMemberships)
			.values({ ...ids, joinedOn: "2026-01-01", leftOn: "2026-01-01" });
		await db.insert(partyMemberships).values(ids);

		const rows = await db
			.select()
			.from(partyMemberships)
			.where(eq(partyMemberships.entityId, ids.entityId));
		expect(rows.map((r) => [r.joinedOn, r.leftOn, r.leftReason])).toEqual(
			expect.arrayContaining([
				["2026-01-01", "2026-01-01", null],
				[null, null, null],
			]),
		);
	});

	it("rejects a second open stint for one entity", async () => {
		const ids = await insertPc();
		await db.insert(partyMemberships).values(ids);

		await expect(db.insert(partyMemberships).values(ids)).rejects.toMatchObject(
			{
				cause: { constraint_name: "party_memberships_open_entity_unique" },
			},
		);
	});

	it("rejects a left_on earlier than joined_on", async () => {
		const ids = await insertPc();

		await expect(
			db
				.insert(partyMemberships)
				.values({ ...ids, joinedOn: "2026-01-02", leftOn: "2026-01-01" }),
		).rejects.toMatchObject({
			cause: { constraint_name: "party_memberships_dates_check" },
		});
	});

	it("backfills one open row with null joined_on for each active pc only", async () => {
		// Temp tables shadow the real ones, so the unscoped INSERT never sees
		// rows that concurrently running test files have committed.
		await db.execute(
			sql`CREATE TEMP TABLE entities (LIKE public.entities INCLUDING DEFAULTS) ON COMMIT DROP`,
		);
		await db.execute(
			sql`CREATE TEMP TABLE party_memberships (LIKE public.party_memberships INCLUDING ALL) ON COMMIT DROP`,
		);
		const campaignId = "11111111-1111-1111-1111-111111111111";
		const inserted = await db
			.insert(entities)
			.values([
				{ campaignId, name: "Active PC", type: "pc" },
				{ campaignId, name: "Archived PC", type: "pc", status: "archived" },
				{ campaignId, name: "Active NPC", type: "npc" },
			])
			.returning();

		await db.execute(sql.raw(backfillStatement()));

		const rows = await db.select().from(partyMemberships);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			campaignId,
			entityId: inserted[0]?.id,
			joinedOn: null,
			leftOn: null,
			leftReason: null,
		});
	});
});
