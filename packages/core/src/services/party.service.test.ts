import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { sessions } from "../db/schema/index.js";
import { partyMemberships } from "../db/schema/tables.js";
import { createTestDb, deleteCampaignTree } from "../db/test-helpers.js";
import { NotFoundError, ValidationError } from "../lib/errors.js";
import { campaignService } from "./campaign.service.js";
import { entityService } from "./entity.service.js";
import { partyService } from "./party.service.js";

// Two connections so the concurrent-join test can overlap two transactions.
const { db, close } = createTestDb({ max: 2 });

afterAll(async () => {
	await close();
});

const today = () => new Date().toISOString().slice(0, 10);

// join/leave open their own db.transaction(), so cleanup is explicit
// (.claude/rules/backend.md "Test DB pattern").
describe("partyService", () => {
	let campaignId: string;
	let otherCampaignId: string;

	async function newCampaign(name: string) {
		const campaign = await campaignService.create(db, {
			name,
			theme: "fantasy",
		});
		return campaign.id;
	}

	async function newEntity(
		name: string,
		type: "pc" | "npc" = "pc",
		inCampaign = campaignId,
	) {
		const entity = await entityService.create(db, {
			campaignId: inCampaign,
			name,
			type,
		});
		return entity.id;
	}

	async function newSession(sessionNumber: number, date: string) {
		await db.insert(sessions).values({
			campaignId,
			sessionNumber,
			date: new Date(date),
			content: "Played.",
		});
	}

	const names = (entries: { name: string }[]) =>
		entries.map((e) => e.name).sort();

	beforeEach(async () => {
		campaignId = await newCampaign("Party Campaign");
		otherCampaignId = await newCampaign("Other Party Campaign");
	});

	afterEach(async () => {
		await deleteCampaignTree(db, campaignId);
		await deleteCampaignTree(db, otherCampaignId);
	});

	it("join, leave and rejoin yield two stints in history and one in list", async () => {
		const entityId = await newEntity("Aria");

		await partyService.join(db, {
			campaignId,
			entityId,
			joinedOn: "2026-01-01",
		});
		await partyService.leave(db, {
			campaignId,
			entityId,
			leftOn: "2026-02-01",
			leftReason: "benched",
		});
		await partyService.join(db, {
			campaignId,
			entityId,
			joinedOn: "2026-03-01",
		});

		const history = await partyService.history(db, { campaignId, entityId });
		expect(history.map((s) => [s.joinedOn, s.leftOn, s.leftReason])).toEqual([
			["2026-01-01", "2026-02-01", "benched"],
			["2026-03-01", null, null],
		]);
		expect(await partyService.list(db, { campaignId })).toEqual([
			{
				entityId,
				name: "Aria",
				joinedOn: "2026-03-01",
				leftOn: null,
				leftReason: null,
			},
		]);
	});

	it("defaults joinedOn and leftOn to today's UTC day", async () => {
		const entityId = await newEntity("Aria");

		const joined = await partyService.join(db, { campaignId, entityId });
		const left = await partyService.leave(db, { campaignId, entityId });

		expect(joined.joinedOn).toBe(today());
		expect(left.leftOn).toBe(today());
		expect(left.leftReason).toBeNull();
	});

	it("includes a PC as of the session on their leftOn day, not the next day", async () => {
		const entityId = await newEntity("Aria");
		await newSession(1, "2026-02-01T23:30:00Z");
		await newSession(2, "2026-02-02T00:30:00Z");
		await partyService.join(db, {
			campaignId,
			entityId,
			joinedOn: "2026-01-01",
		});
		await partyService.leave(db, {
			campaignId,
			entityId,
			leftOn: "2026-02-01",
		});

		const at = (sessionNumber: number) =>
			partyService.list(db, { campaignId, asOf: { sessionNumber } });
		expect(names(await at(1))).toEqual(["Aria"]);
		expect(await at(2)).toEqual([]);
		expect(await partyService.list(db, { campaignId })).toEqual([]);
	});

	it("uses the latest date when several sessions share a number", async () => {
		const entityId = await newEntity("Aria");
		await newSession(1, "2026-01-01T12:00:00Z");
		await newSession(1, "2026-03-01T12:00:00Z");
		await partyService.join(db, {
			campaignId,
			entityId,
			joinedOn: "2026-02-01",
		});

		const entries = await partyService.list(db, {
			campaignId,
			asOf: { sessionNumber: 1 },
		});

		expect(names(entries)).toEqual(["Aria"]);
	});

	it("shows a backfilled null-joinedOn PC for any past date", async () => {
		const entityId = await newEntity("Aria");
		await db.insert(partyMemberships).values({ campaignId, entityId });

		const entries = await partyService.list(db, {
			campaignId,
			asOf: { date: "1900-01-01" },
		});

		expect(entries).toMatchObject([{ entityId, joinedOn: null }]);
	});

	it("still shows an archived PC in the past", async () => {
		const entityId = await newEntity("Aria");
		await partyService.join(db, {
			campaignId,
			entityId,
			joinedOn: "2026-01-01",
		});
		await entityService.archive(db, campaignId, entityId);

		const entries = await partyService.list(db, {
			campaignId,
			asOf: { date: "2026-01-02" },
		});

		expect(names(entries)).toEqual(["Aria"]);
	});

	it("returns the latest stint when two touch the same day", async () => {
		const entityId = await newEntity("Aria");
		const stint = { campaignId, entityId };
		await partyService.join(db, { ...stint, joinedOn: "2026-01-01" });
		await partyService.leave(db, { ...stint, leftOn: "2026-02-01" });
		await partyService.join(db, { ...stint, joinedOn: "2026-02-01" });

		const entries = await partyService.list(db, {
			campaignId,
			asOf: { date: "2026-02-01" },
		});

		expect(entries).toMatchObject([{ joinedOn: "2026-02-01", leftOn: null }]);
		expect(entries).toHaveLength(1);
	});

	it("orders a null joinedOn first in history", async () => {
		const entityId = await newEntity("Aria");
		await db.insert(partyMemberships).values({ campaignId, entityId });
		await partyService.leave(db, {
			campaignId,
			entityId,
			leftOn: "2026-02-01",
		});
		await partyService.join(db, {
			campaignId,
			entityId,
			joinedOn: "2026-03-01",
		});

		const history = await partyService.history(db, { campaignId, entityId });

		expect(history.map((s) => s.joinedOn)).toEqual([null, "2026-03-01"]);
	});

	it("rejects joining twice", async () => {
		const entityId = await newEntity("Aria");
		await partyService.join(db, { campaignId, entityId });

		await expect(
			partyService.join(db, { campaignId, entityId }),
		).rejects.toThrow(ValidationError);
	});

	it("turns a concurrent second join into ValidationError", async () => {
		const entityId = await newEntity("Aria");
		let second: Promise<unknown> = Promise.resolve();

		// The uncommitted stint is invisible to join's check, so join gets as far
		// as its insert and waits there on the unique index.
		await db.transaction(async (tx) => {
			await tx.insert(partyMemberships).values({ campaignId, entityId });
			second = partyService.join(db, { campaignId, entityId });
			second.catch(() => {});
			await new Promise((resolve) => setTimeout(resolve, 200));
		});

		await expect(second).rejects.toThrow(ValidationError);
	});

	it("rejects joining an npc or an archived pc", async () => {
		const npc = await newEntity("Ismark", "npc");
		const archived = await newEntity("Aria");
		await entityService.archive(db, campaignId, archived);

		for (const entityId of [npc, archived]) {
			await expect(
				partyService.join(db, { campaignId, entityId }),
			).rejects.toThrow(ValidationError);
		}
	});

	it("rejects joining before an earlier stint's leftOn", async () => {
		const entityId = await newEntity("Aria");
		const stint = { campaignId, entityId };
		await partyService.join(db, { ...stint, joinedOn: "2026-01-01" });
		await partyService.leave(db, { ...stint, leftOn: "2026-02-01" });

		await expect(
			partyService.join(db, { ...stint, joinedOn: "2026-01-31" }),
		).rejects.toThrow(ValidationError);
	});

	it("rejects leaving with no open stint", async () => {
		const entityId = await newEntity("Aria");

		await expect(
			partyService.leave(db, { campaignId, entityId }),
		).rejects.toThrow(ValidationError);
	});

	it("rejects a leftOn before joinedOn", async () => {
		const entityId = await newEntity("Aria");
		await partyService.join(db, {
			campaignId,
			entityId,
			joinedOn: "2026-02-01",
		});

		await expect(
			partyService.leave(db, { campaignId, entityId, leftOn: "2026-01-31" }),
		).rejects.toThrow(ValidationError);
	});

	it("leaves inside a caller's transaction", async () => {
		const entityId = await newEntity("Aria");
		await partyService.join(db, { campaignId, entityId });

		await db.transaction((tx) =>
			partyService.leave(tx, { campaignId, entityId }),
		);

		expect(await partyService.list(db, { campaignId })).toEqual([]);
	});

	it("throws NotFoundError for an entity from another campaign", async () => {
		const entityId = await newEntity("Stranger", "pc", otherCampaignId);
		const input = { campaignId, entityId };

		await expect(partyService.join(db, input)).rejects.toThrow(NotFoundError);
		await expect(partyService.leave(db, input)).rejects.toThrow(NotFoundError);
		await expect(partyService.history(db, input)).rejects.toThrow(
			NotFoundError,
		);
	});

	it("never lists another campaign's rows", async () => {
		const entityId = await newEntity("Stranger", "pc", otherCampaignId);
		await partyService.join(db, {
			campaignId: otherCampaignId,
			entityId,
			joinedOn: "2026-01-01",
		});

		expect(await partyService.list(db, { campaignId })).toEqual([]);
		expect(
			await partyService.list(db, {
				campaignId,
				asOf: { date: "2026-01-02" },
			}),
		).toEqual([]);
		const rows = await db
			.select()
			.from(partyMemberships)
			.where(eq(partyMemberships.entityId, entityId));
		expect(rows).toHaveLength(1);
	});

	it("throws NotFoundError for an unknown sessionNumber", async () => {
		await expect(
			partyService.list(db, { campaignId, asOf: { sessionNumber: 99 } }),
		).rejects.toThrow(NotFoundError);
	});
});
