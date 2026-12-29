import {
	type SQL,
	and,
	desc,
	eq,
	gt,
	gte,
	isNull,
	lte,
	or,
	sql,
} from "drizzle-orm";
import type { Database, Transaction } from "../db/index.js";
import { entities, sessions } from "../db/schema/index.js";
import { partyMemberships } from "../db/schema/tables.js";
import { NotFoundError, ValidationError } from "../lib/errors.js";
import { first } from "../lib/utils.js";

export type PartyAsOf = { date: string } | { sessionNumber: number };

interface MemberInput {
	campaignId: string;
	entityId: string;
}

/** The UTC calendar day of `date`, as YYYY-MM-DD. */
function utcDay(date = new Date()): string {
	return date.toISOString().slice(0, 10);
}

const OPEN_STINT_INDEX = "party_memberships_open_entity_unique";

const alreadyInParty = (entityId: string) =>
	new ValidationError(`Entity ${entityId} is already in the party`);

// History order: an unrecorded joinedOn first, an open stint after a closed
// one that began the same day.
const oldestFirst = [
	sql`${partyMemberships.joinedOn} asc nulls first`,
	sql`${partyMemberships.leftOn} asc nulls last`,
	partyMemberships.createdAt,
];

// Not entityService.getById: entity.service imports this module.
async function getMember(
	db: Database | Transaction,
	{ campaignId, entityId }: MemberInput,
) {
	const rows = await db
		.select({ type: entities.type, status: entities.status })
		.from(entities)
		.where(and(eq(entities.id, entityId), eq(entities.campaignId, campaignId)));
	const row = rows[0];
	if (!row) throw new NotFoundError("Entity", entityId);
	return row;
}

function stintsOf({ campaignId, entityId }: MemberInput) {
	return and(
		eq(partyMemberships.campaignId, campaignId),
		eq(partyMemberships.entityId, entityId),
	);
}

async function sessionDay(
	db: Database | Transaction,
	campaignId: string,
	sessionNumber: number,
) {
	const rows = await db
		.select({ date: sessions.date })
		.from(sessions)
		.where(
			and(
				eq(sessions.campaignId, campaignId),
				eq(sessions.sessionNumber, sessionNumber),
			),
		)
		.orderBy(desc(sessions.date))
		.limit(1);
	const row = rows[0];
	if (!row) throw new NotFoundError("Session", String(sessionNumber));
	return utcDay(row.date);
}

export const partyService = {
	/** The stint the entity is currently in, or undefined. */
	async getOpenStint(
		db: Database | Transaction,
		campaignId: string,
		entityId: string,
	) {
		const rows = await db
			.select()
			.from(partyMemberships)
			.where(
				and(
					stintsOf({ campaignId, entityId }),
					isNull(partyMemberships.leftOn),
				),
			);
		return rows[0];
	},

	async join(
		db: Database | Transaction,
		input: MemberInput & { joinedOn?: string },
	) {
		const { campaignId, entityId } = input;
		const joinedOn = input.joinedOn ?? utcDay();
		try {
			return await db.transaction(async (tx) => {
				const member = await getMember(tx, input);
				if (member.type !== "pc") {
					throw new ValidationError("Only a pc can join the party");
				}
				if (member.status === "archived") {
					throw new ValidationError("An archived pc cannot join the party");
				}
				if (await partyService.getOpenStint(tx, campaignId, entityId)) {
					throw alreadyInParty(entityId);
				}
				const [overlap] = await tx
					.select({ leftOn: partyMemberships.leftOn })
					.from(partyMemberships)
					.where(and(stintsOf(input), gt(partyMemberships.leftOn, joinedOn)))
					.orderBy(desc(partyMemberships.leftOn))
					.limit(1);
				if (overlap) {
					throw new ValidationError(
						`joinedOn ${joinedOn} is before the previous stint ended (${overlap.leftOn})`,
					);
				}
				const rows = await tx
					.insert(partyMemberships)
					.values({ campaignId, entityId, joinedOn })
					.returning();
				return first(rows);
			});
		} catch (error) {
			// A concurrent join that passed the check above loses on the index.
			const cause = (error as { cause?: { constraint_name?: string } }).cause;
			if (cause?.constraint_name === OPEN_STINT_INDEX) {
				throw alreadyInParty(entityId);
			}
			throw error;
		}
	},

	async leave(
		db: Database | Transaction,
		input: MemberInput & { leftOn?: string; leftReason?: string },
	) {
		const { campaignId, entityId } = input;
		const leftOn = input.leftOn ?? utcDay();
		return db.transaction(async (tx) => {
			await getMember(tx, input);
			const stint = await partyService.getOpenStint(tx, campaignId, entityId);
			if (!stint) {
				throw new ValidationError(`Entity ${entityId} is not in the party`);
			}
			if (stint.joinedOn && leftOn < stint.joinedOn) {
				throw new ValidationError(
					`leftOn ${leftOn} is before joinedOn ${stint.joinedOn}`,
				);
			}
			const rows = await tx
				.update(partyMemberships)
				.set({ leftOn, leftReason: input.leftReason ?? null })
				.where(eq(partyMemberships.id, stint.id))
				.returning();
			return first(rows);
		});
	},

	/** Closes the open stint of an entity being archived; the caller checks there is one. */
	async closeForArchive(db: Database | Transaction, input: MemberInput) {
		const stint = await partyService.getOpenStint(
			db,
			input.campaignId,
			input.entityId,
		);
		const today = utcDay();
		// A stint that hasn't started yet ends the day it starts, so left_on
		// never precedes joined_on.
		const leftOn =
			stint?.joinedOn && stint.joinedOn > today ? stint.joinedOn : today;
		return partyService.leave(db, {
			...input,
			leftOn,
			leftReason: "archived",
		});
	},

	/** Who is in the party now, or was on `asOf`'s day: one entry per entity. */
	async list(
		db: Database | Transaction,
		input: { campaignId: string; asOf?: PartyAsOf },
	) {
		const { campaignId, asOf } = input;
		let during: SQL | undefined = isNull(partyMemberships.leftOn);
		if (asOf) {
			const day =
				"date" in asOf
					? asOf.date
					: await sessionDay(db, campaignId, asOf.sessionNumber);
			during = and(
				or(
					isNull(partyMemberships.joinedOn),
					lte(partyMemberships.joinedOn, day),
				),
				or(isNull(partyMemberships.leftOn), gte(partyMemberships.leftOn, day)),
			);
		}
		const rows = await db
			.select({
				entityId: partyMemberships.entityId,
				name: entities.name,
				joinedOn: partyMemberships.joinedOn,
				leftOn: partyMemberships.leftOn,
				leftReason: partyMemberships.leftReason,
			})
			.from(partyMemberships)
			.innerJoin(entities, eq(partyMemberships.entityId, entities.id))
			.where(and(eq(partyMemberships.campaignId, campaignId), during))
			.orderBy(...oldestFirst);
		// The later row overwrites, so the latest stint wins.
		return [...new Map(rows.map((row) => [row.entityId, row])).values()];
	},

	/** Every stint of one PC, oldest first. */
	async history(db: Database | Transaction, input: MemberInput) {
		await getMember(db, input);
		return db
			.select()
			.from(partyMemberships)
			.where(stintsOf(input))
			.orderBy(...oldestFirst);
	},
};
