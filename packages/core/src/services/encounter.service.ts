import {
	ENCOUNTER_MAX_MEMBERS,
	ENCOUNTER_MEMBER_MAX_COUNT,
} from "@questlog/shared";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Database, Transaction } from "../db/index.js";
import {
	campaigns,
	encounterMembers,
	encounters,
	entities,
} from "../db/schema/index.js";
import { NotFoundError, ValidationError } from "../lib/errors.js";
import { first } from "../lib/utils.js";
import {
	type ExtractedEncounterCreature,
	entityService,
	isSameCreatureName,
} from "./entity.service.js";

interface SaveEncounterInput {
	campaignId: string;
	name: string;
	notes?: string;
	members: { entityId: string; count: number }[];
}

export interface MatchedEncounterMember {
	entityId: string;
	name: string;
	type: string;
	count: number;
	/** The distinct creature names from the description that resolved to this monster. */
	requestedNames: string[];
}

export interface NewMonsterCandidate {
	name: string;
	count: number;
}

export interface GeneratedEncounterPlan {
	matched: MatchedEncounterMember[];
	newMonsterCandidates: NewMonsterCandidate[];
}

async function assertMembersInCampaign(
	tx: Transaction,
	campaignId: string,
	members: { entityId: string }[],
) {
	const entityIds = [...new Set(members.map((m) => m.entityId))];
	if (entityIds.length === 0) return;
	const found = await tx
		.select({ id: entities.id })
		.from(entities)
		.where(
			and(inArray(entities.id, entityIds), eq(entities.campaignId, campaignId)),
		);
	const foundIds = new Set(found.map((r) => r.id));
	const missing = entityIds.find((id) => !foundIds.has(id));
	if (missing) throw new NotFoundError("Entity", missing);
}

const inCampaign = (campaignId: string, encounterId: string) =>
	and(eq(encounters.id, encounterId), eq(encounters.campaignId, campaignId));

export const encounterService = {
	/**
	 * Splits extracted creatures into roster monsters (matched by name up to case, whitespace or a simple plural, type "monster" only) and names with no roster match. Creatures resolving to the same entity / same name are merged and their counts summed. Throws `ValidationError` when there are no creatures, or when the merged roster has more members or a higher count than `save` accepts. Read-only.
	 */
	async planFromCreatures(
		db: Database,
		campaignId: string,
		creatures: ExtractedEncounterCreature[],
	): Promise<GeneratedEncounterPlan> {
		if (creatures.length === 0) {
			throw new ValidationError(
				"No creatures found in the description. Name at least one creature or monster.",
			);
		}

		const matched = new Map<string, MatchedEncounterMember>();
		const unmatched: NewMonsterCandidate[] = [];

		for (const { creatureName, count } of creatures) {
			const name = creatureName.trim();
			const entity = await entityService.findByNameAndType(
				db,
				campaignId,
				name,
				"monster",
			);
			if (entity) {
				const existing = matched.get(entity.id);
				if (existing) {
					existing.count += count;
					if (!existing.requestedNames.includes(name)) {
						existing.requestedNames.push(name);
					}
				} else {
					matched.set(entity.id, {
						entityId: entity.id,
						name: entity.name,
						type: entity.type,
						count,
						requestedNames: [name],
					});
				}
				continue;
			}
			const existing = unmatched.find((c) => isSameCreatureName(c.name, name));
			if (existing) existing.count += count;
			else unmatched.push({ name, count });
		}

		const plan = {
			matched: [...matched.values()],
			newMonsterCandidates: unmatched,
		};
		const memberTotal = matched.size + unmatched.length;
		if (memberTotal > ENCOUNTER_MAX_MEMBERS) {
			throw new ValidationError(
				`Too many different creatures: ${memberTotal}. The most members one encounter can have is ${ENCOUNTER_MAX_MEMBERS}.`,
			);
		}
		const overCap = [...plan.matched, ...plan.newMonsterCandidates].find(
			(member) => member.count > ENCOUNTER_MEMBER_MAX_COUNT,
		);
		if (overCap) {
			throw new ValidationError(
				`Too many of "${overCap.name}": ${overCap.count}. The most one encounter can hold of a creature is ${ENCOUNTER_MEMBER_MAX_COUNT}.`,
			);
		}
		return plan;
	},

	/** Applies a `planFromCreatures` plan: creates each new monster (bare name, no stat data) then saves the encounter over matched + created members. Pass a transaction so the whole thing is atomic. */
	async savePlan(
		db: Database | Transaction,
		input: {
			campaignId: string;
			name: string;
			notes?: string;
		} & GeneratedEncounterPlan,
	) {
		const members = input.matched.map(({ entityId, count }) => ({
			entityId,
			count,
		}));
		const createdEntityIds: string[] = [];
		for (const candidate of input.newMonsterCandidates) {
			const entity = await entityService.create(db, {
				campaignId: input.campaignId,
				name: candidate.name,
				type: "monster",
			});
			createdEntityIds.push(entity.id);
			members.push({ entityId: entity.id, count: candidate.count });
		}
		const encounter = await encounterService.save(db, {
			campaignId: input.campaignId,
			name: input.name,
			notes: input.notes,
			members,
		});
		return { ...encounter, createdEntityIds };
	},

	/** Additive-only: never mutates an existing encounter. Campaign and member entities are validated with campaign-filtered queries (no *Unscoped call). */
	async save(db: Database | Transaction, input: SaveEncounterInput) {
		return db.transaction(async (tx) => {
			const campaignRows = await tx
				.select({ id: campaigns.id })
				.from(campaigns)
				.where(eq(campaigns.id, input.campaignId));
			if (campaignRows.length === 0) {
				throw new NotFoundError("Campaign", input.campaignId);
			}

			await assertMembersInCampaign(tx, input.campaignId, input.members);

			const encounterRows = await tx
				.insert(encounters)
				.values({
					campaignId: input.campaignId,
					name: input.name,
					notes: input.notes ?? null,
				})
				.returning();
			const encounter = first(encounterRows);

			if (input.members.length > 0) {
				await tx.insert(encounterMembers).values(
					input.members.map((member) => ({
						encounterId: encounter.id,
						entityId: member.entityId,
						count: member.count,
					})),
				);
			}

			return encounter;
		});
	},

	/** Omitted fields are left alone; `members` replaces the whole roster. */
	async update(
		db: Database | Transaction,
		input: {
			campaignId: string;
			encounterId: string;
			name?: string;
			notes?: string | null;
			members?: { entityId: string; count?: number }[];
		},
	) {
		return db.transaction(async (tx) => {
			// Updating first also locks the row, so a concurrent delete waits.
			const rows = await tx
				.update(encounters)
				.set({ name: input.name, notes: input.notes, updatedAt: new Date() })
				.where(inCampaign(input.campaignId, input.encounterId))
				.returning();
			const encounter = rows[0];
			if (!encounter) {
				throw new NotFoundError("Encounter", input.encounterId);
			}

			if (input.members) {
				await assertMembersInCampaign(tx, input.campaignId, input.members);
				await tx
					.delete(encounterMembers)
					.where(eq(encounterMembers.encounterId, encounter.id));
				if (input.members.length > 0) {
					await tx.insert(encounterMembers).values(
						input.members.map((member) => ({
							encounterId: encounter.id,
							entityId: member.entityId,
							count: member.count ?? 1,
						})),
					);
				}
			}

			return encounter;
		});
	},

	/** Permanent: removes the encounter and its roster rows, never the entities. */
	async delete(
		db: Database | Transaction,
		campaignId: string,
		encounterId: string,
	) {
		return db.transaction(async (tx) => {
			const [encounter] = await tx
				.select()
				.from(encounters)
				.where(inCampaign(campaignId, encounterId))
				.for("update");
			if (!encounter) throw new NotFoundError("Encounter", encounterId);

			await tx
				.delete(encounterMembers)
				.where(eq(encounterMembers.encounterId, encounter.id));
			await tx.delete(encounters).where(inCampaign(campaignId, encounterId));

			return encounter;
		});
	},

	/** Every encounter in the campaign, name + member-count summary (not full member detail) — matches entityService.list's shape. */
	async list(db: Database, campaignId: string) {
		const rows = await db
			.select({
				id: encounters.id,
				campaignId: encounters.campaignId,
				name: encounters.name,
				notes: encounters.notes,
				createdAt: encounters.createdAt,
				updatedAt: encounters.updatedAt,
				memberCount: sql<number>`count(${encounterMembers.id})`.mapWith(Number),
			})
			.from(encounters)
			.leftJoin(
				encounterMembers,
				eq(encounterMembers.encounterId, encounters.id),
			)
			.where(eq(encounters.campaignId, campaignId))
			.groupBy(encounters.id)
			.orderBy(asc(encounters.createdAt), asc(encounters.id));

		return rows;
	},

	/** The encounter plus its members, each resolved to `{ entityId, name, type, count }` — a joined read, same shape get_entity already attaches items. */
	async getById(db: Database, campaignId: string, encounterId: string) {
		const encounterRows = await db
			.select()
			.from(encounters)
			.where(inCampaign(campaignId, encounterId));
		const encounter = encounterRows[0];
		if (!encounter) throw new NotFoundError("Encounter", encounterId);

		const memberRows = await db
			.select({
				entityId: entities.id,
				name: entities.name,
				type: entities.type,
				count: encounterMembers.count,
			})
			.from(encounterMembers)
			.innerJoin(entities, eq(entities.id, encounterMembers.entityId))
			.where(eq(encounterMembers.encounterId, encounterId))
			.orderBy(asc(encounterMembers.createdAt), asc(encounterMembers.id));

		return { ...encounter, members: memberRows };
	},
};
