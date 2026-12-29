import type Anthropic from "@anthropic-ai/sdk";
import {
	ENTITY_TYPES,
	EncounterCreatureExtraction,
	type EntityType,
	STAT_BLOCK_FIELD_NAMES,
	type StatBlockInput,
} from "@questlog/shared";
import { and, eq, sql } from "drizzle-orm";
import type { Database, Transaction } from "../db/index.js";
import { entities } from "../db/schema/index.js";
import {
	AmbiguousEntityError,
	NotFoundError,
	ValidationError,
} from "../lib/errors.js";
import { first } from "../lib/utils.js";
import { CONTEXT_CONFIG, contextService } from "./context.service.js";
import type { ContextCitation } from "./context.service.js";
import {
	rangesOverlap,
	tokenizeWords,
} from "./entity-candidate-detection.service.js";
import { llmService as defaultLlmService } from "./llm.service.js";
import type { LlmService } from "./llm.service.js";
import { partyService } from "./party.service.js";
import type { FetchFn } from "./voyage.client.js";

export interface EntitySpan {
	entityId: string;
	entityName: string;
	entityType: string;
	startIndex: number;
	endIndex: number;
	matchType: "confirmed" | "ambiguous";
	candidates: { id: string; name: string }[];
}

/** Widens `EntityType` with "unclassified" — see IMPLEMENTATION_NOTES.md § G-021 (T-119) for why this isn't added to `ENTITY_TYPES` itself. */
export type EntityCandidateEntityType = EntityType | "unclassified";

/** A proposed new entity from free text — not yet linked to a DB row. */
export interface EntityCandidateProposal {
	name: string;
	entityType: EntityCandidateEntityType;
	description: string;
	startIndex: number;
	endIndex: number;
}

export interface DetectSpansInput {
	campaignId: string;
	text: string;
	dismissedEntityTexts?: string[];
}

interface DetectCandidatesInput {
	campaignId: string;
	text: string;
	/** Injectable structured-extraction client override (tests inject a mock; production defaults to the real client) — mirrors `createSeeded`'s `fetchFn` override for Voyage. */
	llmService?: Pick<LlmService, "callClaudeStructured">;
}

/** Raw shape returned by the structured-extraction call, before entityType validation. */
interface RawCandidateExtraction {
	name: string;
	entityType: string;
	description: string;
	startIndex: number;
	endIndex: number;
}

interface CandidateExtractionResult {
	candidates: RawCandidateExtraction[];
}

const CANDIDATE_EXTRACTION_SCHEMA_NAME = "propose_entity_candidates";

const CANDIDATE_EXTRACTION_PROMPT_PREAMBLE = `Identify every new named entity (NPC, location, faction, item, story arc, player character, monster, or campaign rule) mentioned in the document text below that is not already a known entity. For each one, report its name, a best-guess entityType, a one-sentence description drawn from the text, and the character start/end offsets of its first mention in the text. Use entityType "unclassified" only when the entity genuinely cannot be classified into any of ${ENTITY_TYPES.join(", ")}.`;

/** Marker separating the fixed preamble from the raw document text — exported so tests can recover the original text from a captured prompt without re-parsing arbitrary prompt structure. */
export const CANDIDATE_EXTRACTION_TEXT_MARKER = "\n\nDocument text:\n";

function buildCandidateExtractionPrompt(text: string): string {
	return `${CANDIDATE_EXTRACTION_PROMPT_PREAMBLE}${CANDIDATE_EXTRACTION_TEXT_MARKER}${text}`;
}

const CANDIDATE_EXTRACTION_SCHEMA: Anthropic.Tool.InputSchema = {
	type: "object",
	properties: {
		candidates: {
			type: "array",
			items: {
				type: "object",
				properties: {
					name: { type: "string" },
					entityType: {
						type: "string",
						enum: [...ENTITY_TYPES, "unclassified"],
					},
					description: { type: "string" },
					startIndex: { type: "number" },
					endIndex: { type: "number" },
				},
				required: [
					"name",
					"entityType",
					"description",
					"startIndex",
					"endIndex",
				],
			},
		},
	},
	required: ["candidates"],
};

function toCandidateEntityType(raw: string): EntityCandidateEntityType {
	return (ENTITY_TYPES as readonly string[]).includes(raw)
		? (raw as EntityType)
		: "unclassified";
}

/** One creature group pulled from a DM's freeform encounter description. */
export type ExtractedEncounterCreature =
	EncounterCreatureExtraction["creatures"][number];

const ENCOUNTER_EXTRACTION_SCHEMA_NAME = "extract_encounter_creatures";

const ENCOUNTER_EXTRACTION_PROMPT_PREAMBLE =
	'List every distinct creature or monster group in the encounter description below, as a creatureName (singular, e.g. "goblin", not "goblins") and the number of that creature present (count, 1 when the text gives no number). Report only creatures that take part in the encounter, not scenery, locations, or named non-combatants.';

/** Marker separating the fixed preamble from the DM's raw description — same role as `CANDIDATE_EXTRACTION_TEXT_MARKER`. */
export const ENCOUNTER_EXTRACTION_TEXT_MARKER = "\n\nEncounter description:\n";

const ENCOUNTER_EXTRACTION_SCHEMA: Anthropic.Tool.InputSchema = {
	type: "object",
	properties: {
		creatures: {
			type: "array",
			items: {
				type: "object",
				properties: {
					creatureName: { type: "string" },
					count: { type: "integer" },
				},
				required: ["creatureName", "count"],
			},
		},
	},
	required: ["creatures"],
};

interface EntityCandidate {
	id: string;
	name: string;
	type: string;
}

/**
 * Shared fuzzy-candidate predicate: rows whose name clears the low-threshold
 * word_similarity cutoff for a campaign. Callers select only the columns
 * they need onto this filter, fully Drizzle-typed so nobody hand-casts
 * columns out of Record<string, unknown>. Mirrors search.service.ts's
 * pattern of a raw `sql` fragment embedded inside the query builder rather
 * than a fully raw execute call.
 */
function wordSimilarityCandidateFilter(
	campaignId: string,
	query: string,
	excludeArchived = false,
) {
	return and(
		eq(entities.campaignId, campaignId),
		sql`word_similarity(${entities.name}, ${query}) > 0.15`,
		excludeArchived ? eq(entities.status, "active") : undefined,
	);
}

function escapeRegex(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findExactPositions(
	entityName: string,
	text: string,
): Array<{ start: number; end: number }> {
	const pattern = new RegExp(escapeRegex(entityName), "gi");
	const results: Array<{ start: number; end: number }> = [];
	let result = pattern.exec(text);
	while (result !== null) {
		results.push({
			start: result.index,
			end: result.index + entityName.length,
		});
		result = pattern.exec(text);
	}
	return results;
}

// Pure-JS trigram similarity — same algorithm as pg_trgm similarity().
// Eliminates per-token DB round-trips that would otherwise be O(candidates × tokens).
function trigramSet(s: string): Set<string> {
	const padded = `  ${s.toLowerCase()} `;
	const grams = new Set<string>();
	for (let i = 0; i < padded.length - 2; i++) {
		grams.add(padded.slice(i, i + 3));
	}
	return grams;
}

function trigramSimilarity(a: string, b: string): number {
	const setA = trigramSet(a);
	const setB = trigramSet(b);
	if (setA.size === 0 && setB.size === 0) return 1;
	if (setA.size === 0 || setB.size === 0) return 0;
	let intersection = 0;
	for (const g of setA) {
		if (setB.has(g)) intersection++;
	}
	return (2 * intersection) / (setA.size + setB.size);
}

// Confirmation threshold for pure-JS trigram similarity, shared by detectSpans'
// fuzzy span matching and getByNameWithMatch's fuzzy name lookup.
const FUZZY_THRESHOLD = 0.4;

function findFuzzyPositions(
	entityName: string,
	text: string,
): Array<{ start: number; end: number }> {
	const entityWordCount = entityName.trim().split(/\s+/).length;
	const tokens = tokenizeWords(text);
	if (tokens.length === 0) return [];

	const results: Array<{ start: number; end: number }> = [];

	if (entityWordCount === 1) {
		for (const token of tokens) {
			if (trigramSimilarity(entityName, token.word) >= FUZZY_THRESHOLD) {
				results.push({ start: token.start, end: token.end });
			}
		}
	} else {
		for (let i = 0; i <= tokens.length - entityWordCount; i++) {
			const window = tokens.slice(i, i + entityWordCount);
			const first = window[0];
			const last = window[window.length - 1];
			if (!first || !last) continue;
			const windowText = text.slice(first.start, last.end);
			if (trigramSimilarity(entityName, windowText) >= FUZZY_THRESHOLD) {
				results.push({ start: first.start, end: last.end });
			}
		}
	}

	return results;
}

function isSentenceEndChar(ch: string | undefined): boolean {
	return ch === "." || ch === "!" || ch === "?";
}

/**
 * Extract the sentence surrounding a matched entity span, for the
 * deterministic consolidation excerpt (log_session's entity consolidation
 * step). Falls back to the whole text when no sentence boundary is found.
 */
export function extractExcerpt(
	text: string,
	span: { startIndex: number; endIndex: number },
): string {
	let start = 0;
	for (let i = span.startIndex - 1; i >= 0; i--) {
		if (isSentenceEndChar(text[i])) {
			start = i + 1;
			break;
		}
	}

	let end = text.length;
	for (let i = span.endIndex; i < text.length; i++) {
		if (isSentenceEndChar(text[i])) {
			end = i + 1;
			break;
		}
	}

	return text.slice(start, end).trim();
}

/**
 * Groups matching chunks by source and joins each source's excerpts into its
 * own labeled paragraph — surfaces a multi-source conflict instead of
 * silently blending voices into one paragraph (G-016).
 */
function buildSeededDraft(
	seedChunks: Array<{
		sourceId: string | null;
		sourceName: string | null;
		content: string;
	}>,
): string {
	const bySource = new Map<string, { label: string; excerpts: string[] }>();
	for (const chunk of seedChunks) {
		const key = chunk.sourceId ?? "unknown";
		const existing = bySource.get(key);
		if (existing) {
			existing.excerpts.push(chunk.content);
		} else {
			bySource.set(key, {
				label: chunk.sourceName ?? "Unknown source",
				excerpts: [chunk.content],
			});
		}
	}
	return Array.from(bySource.values())
		.map(({ label, excerpts }) => `${label}: ${excerpts.join(" ")}`)
		.join("\n");
}

// Named separately (rather than `Awaited<ReturnType<typeof entityService.create>>`)
// so `createSeeded`'s return type doesn't reference `entityService` from inside
// its own initializer — that circular reference made the whole object literal's
// inferred types collapse to `any`.
type EntityRow = typeof entities.$inferSelect;

/** Only the stat-block keys of a wider service input. */
function pickStatBlock(input: StatBlockInput): StatBlockInput {
	return Object.fromEntries(
		STAT_BLOCK_FIELD_NAMES.map((field) => [field, input[field]]),
	);
}

/**
 * Append `note` to `existing`, separated by a blank line — or return `note`
 * alone if `existing` is empty/whitespace-only. Shared join logic behind
 * `appendToDescription`, `appendToDmNotes`, and `borrow_entity`'s dmNotes
 * provenance line (T-170) — distinct from `createSeeded`'s own `---`-divided
 * append, which labels a multi-paragraph lore draft rather than a short note.
 */
export function appendWithSeparator(
	existing: string | null | undefined,
	note: string,
): string {
	return existing?.trim() ? `${existing.trim()}\n\n${note}` : note;
}

/**
 * Every row tied at the top score, among rows scoring at or above
 * `FUZZY_THRESHOLD` — the scoring loop `getByNameWithMatch` and `findByNameAndType`
 * share (each with its own scoring). Empty when nothing clears the threshold.
 */
function topScoringRows<T>(rows: T[], score: (row: T) => number): T[] {
	let bestScore = -1;
	let tied: T[] = [];
	for (const row of rows) {
		const rowScore = score(row);
		if (rowScore < FUZZY_THRESHOLD) continue;
		if (rowScore > bestScore) {
			bestScore = rowScore;
			tied = [row];
		} else if (rowScore === bestScore) {
			tied.push(row);
		}
	}
	return tied;
}

function normalizeName(name: string): string {
	return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** The normalized name plus the singulars it could be a simple plural of. */
function singularForms(name: string): string[] {
	const normalized = normalizeName(name);
	const forms = [normalized];
	if (normalized.endsWith("ies")) forms.push(`${normalized.slice(0, -3)}y`);
	if (normalized.endsWith("ves")) {
		const stem = normalized.slice(0, -3);
		forms.push(`${stem}f`, `${stem}fe`);
	}
	if (/(ch|sh|ss|x|z|o)es$/.test(normalized)) {
		forms.push(normalized.slice(0, -2));
	}
	if (/[^s]s$/.test(normalized)) forms.push(normalized.slice(0, -1));
	return forms;
}

/** True when two creature names differ only by case, whitespace or a simple plural. Deliberately not fuzzy: a "hobgoblin" is not a "goblin". */
export function isSameCreatureName(a: string, b: string): boolean {
	return (
		singularForms(a).includes(normalizeName(b)) ||
		singularForms(b).includes(normalizeName(a))
	);
}

export const entityService = {
	async detectSpans(
		db: Database,
		{ campaignId, text, dismissedEntityTexts = [] }: DetectSpansInput,
	): Promise<EntitySpan[]> {
		if (!text.trim()) return [];

		const dismissed = new Set(dismissedEntityTexts.map((t) => t.toLowerCase()));

		const candidateRows = await db
			.select({ id: entities.id, name: entities.name, type: entities.type })
			.from(entities)
			.where(wordSimilarityCandidateFilter(campaignId, text, true));

		if (candidateRows.length === 0) return [];

		const positionMap = new Map<string, EntityCandidate[]>();

		for (const row of candidateRows) {
			const entity: EntityCandidate = {
				id: row.id,
				name: row.name,
				type: row.type,
			};
			let positions = findExactPositions(entity.name, text);
			if (positions.length === 0) {
				positions = findFuzzyPositions(entity.name, text);
			}
			for (const pos of positions) {
				const key = `${pos.start}:${pos.end}`;
				const existing = positionMap.get(key) ?? [];
				existing.push(entity);
				positionMap.set(key, existing);
			}
		}

		if (positionMap.size === 0) return [];

		const candidates = Array.from(positionMap.entries()).map(
			([key, entityList]) => {
				const [startStr, endStr] = key.split(":");
				return {
					start: Number(startStr),
					end: Number(endStr),
					entities: entityList,
				};
			},
		);

		candidates.sort((a, b) => {
			const lenDiff = b.end - b.start - (a.end - a.start);
			if (lenDiff !== 0) return lenDiff;
			return a.start - b.start;
		});

		const spans: EntitySpan[] = [];
		const coveredRanges: Array<[number, number]> = [];

		for (const candidate of candidates) {
			const overlaps = coveredRanges.some(
				([s, e]) => candidate.start < e && candidate.end > s,
			);
			if (overlaps) continue;

			const matchedText = text.slice(candidate.start, candidate.end);
			if (dismissed.has(matchedText.toLowerCase())) continue;

			coveredRanges.push([candidate.start, candidate.end]);

			const first = candidate.entities[0];
			if (!first) continue;

			if (candidate.entities.length === 1) {
				spans.push({
					entityId: first.id,
					entityName: first.name,
					entityType: first.type,
					startIndex: candidate.start,
					endIndex: candidate.end,
					matchType: "confirmed",
					candidates: [],
				});
			} else {
				spans.push({
					entityId: first.id,
					entityName: first.name,
					entityType: first.type,
					startIndex: candidate.start,
					endIndex: candidate.end,
					matchType: "ambiguous",
					candidates: candidate.entities.map((e) => ({
						id: e.id,
						name: e.name,
					})),
				});
			}
		}

		return spans.sort((a, b) => a.startIndex - b.startIndex);
	},

	async detectCandidates(
		db: Database,
		{ campaignId, text, llmService = defaultLlmService }: DetectCandidatesInput,
	): Promise<EntityCandidateProposal[]> {
		if (!text.trim()) return [];

		const existingSpans = await entityService.detectSpans(db, {
			campaignId,
			text,
		});
		const covered = existingSpans.map((s) => ({
			start: s.startIndex,
			end: s.endIndex,
		}));

		const { data } =
			await llmService.callClaudeStructured<CandidateExtractionResult>({
				prompt: buildCandidateExtractionPrompt(text),
				schemaName: CANDIDATE_EXTRACTION_SCHEMA_NAME,
				schema: CANDIDATE_EXTRACTION_SCHEMA,
				schemaDescription:
					"Structured list of new-entity candidates proposed from the document text.",
			});

		const proposals: EntityCandidateProposal[] = [];
		const seenNames = new Set<string>();
		for (const raw of data.candidates ?? []) {
			const span = { start: raw.startIndex, end: raw.endIndex };
			if (covered.some((c) => rangesOverlap(c, span))) continue;

			// Same name mentioned more than once in one document proposes only
			// once, keyed off its first (earliest) occurrence — otherwise a
			// document mentioning "Vespera Nightveil" twice would stage two
			// candidates for confirmation instead of one.
			if (seenNames.has(raw.name)) continue;
			seenNames.add(raw.name);

			proposals.push({
				name: raw.name,
				entityType: toCandidateEntityType(raw.entityType),
				description: raw.description,
				startIndex: raw.startIndex,
				endIndex: raw.endIndex,
			});
		}

		return proposals;
	},

	async create(
		db: Database | Transaction,
		input: {
			campaignId: string;
			name: string;
			type: string;
			description?: string;
			dmNotes?: string;
			sourceId?: string;
			attributes?: Record<string, unknown>;
			linkedEntityId?: string;
			parentEntityId?: string;
		} & StatBlockInput,
	) {
		// Campaign-scoped lookup (.claude/rules/mcp.md); no parent type restriction (G-053).
		if (input.parentEntityId !== undefined) {
			await entityService.getById(db, input.campaignId, input.parentEntityId);
		}

		const statBlock = pickStatBlock(input);

		if (input.linkedEntityId === undefined) {
			const rows = await db
				.insert(entities)
				.values({
					...statBlock,
					campaignId: input.campaignId,
					name: input.name,
					type: input.type,
					description: input.description ?? null,
					// Never lore-seeded or auto-populated, unlike description — a plain
					// passthrough (T-161, G-032).
					dmNotes: input.dmNotes ?? null,
					sourceId: input.sourceId ?? null,
					attributes: input.attributes ?? {},
					parentEntityId: input.parentEntityId ?? null,
				})
				.returning();
			const row = rows[0];
			if (!row) throw new Error("Entity creation failed");
			return row;
		}

		// Links are symmetric (T-171) — both sides set in one transaction so
		// no reader ever sees a one-directional pointer.
		const linkedEntityId = input.linkedEntityId;
		return db.transaction(async (tx) => {
			const target = await entityService.getById(
				tx,
				input.campaignId,
				linkedEntityId,
			);

			const rows = await tx
				.insert(entities)
				.values({
					...statBlock,
					campaignId: input.campaignId,
					name: input.name,
					type: input.type,
					description: input.description ?? null,
					dmNotes: input.dmNotes ?? null,
					sourceId: input.sourceId ?? null,
					attributes: input.attributes ?? {},
					linkedEntityId,
					parentEntityId: input.parentEntityId ?? null,
				})
				.returning();
			const row = rows[0];
			if (!row) throw new Error("Entity creation failed");

			// Target may already have a partner — clear its stale back-pointer
			// before re-pointing it here.
			if (target.linkedEntityId) {
				await tx
					.update(entities)
					.set({ linkedEntityId: null })
					.where(eq(entities.id, target.linkedEntityId));
			}

			await tx
				.update(entities)
				.set({ linkedEntityId: row.id })
				.where(eq(entities.id, linkedEntityId));

			return row;
		});
	},

	/**
	 * `create_entity`'s lore-seeding variant (T-083, G-016): searches ingested
	 * lore for the entity's name before persisting, and drafts a description
	 * from any match that clears `CONTEXT_CONFIG.seedConfidenceThreshold`. A
	 * caller-supplied description is never overwritten — the draft is
	 * appended as a separate, labeled section instead. Below threshold, the
	 * entity is created exactly as `create` would, but the search results
	 * still come back as citations so nothing found is silently discarded.
	 */
	async createSeeded(
		db: Database,
		input: {
			campaignId: string;
			name: string;
			type: string;
			description?: string;
			dmNotes?: string;
			linkedEntityId?: string;
			parentEntityId?: string;
			fetchFn?: FetchFn;
		} & StatBlockInput,
	): Promise<{
		entity: EntityRow;
		citations: ContextCitation[];
		confidence: number;
		seeded: boolean;
	}> {
		// Fail fast before the (paid) embedding search below.
		if (input.parentEntityId !== undefined) {
			await entityService.getById(db, input.campaignId, input.parentEntityId);
		}

		const results = await contextService.searchChunks(db, {
			campaignId: input.campaignId,
			// `type` is a hint appended to the query text, not a hard filter —
			// mirrors context.service.ts's formatEntity line shape.
			query: `${input.name} (${input.type})`,
			fetchFn: input.fetchFn,
		});

		// searchChunks sorts by combinedScore (recency-blended, T-082), so
		// results[0] isn't necessarily the chunk with the highest raw score —
		// gate on the max raw score across all results, not array position.
		const confidence = results.reduce((max, r) => Math.max(max, r.score), 0);
		const seeded = confidence >= CONTEXT_CONFIG.seedConfidenceThreshold;

		const citations: ContextCitation[] = results.map((r) => ({
			chunkId: r.chunkId,
			sourceName: r.sourceName,
			sourceId: r.sourceId,
		}));

		let description = input.description;
		let attributes: Record<string, unknown> | undefined;

		if (seeded) {
			const seedChunks = results.filter(
				(r) => r.score >= CONTEXT_CONFIG.seedConfidenceThreshold,
			);
			const draft = buildSeededDraft(seedChunks);
			description = input.description
				? `${input.description}\n\n---\nSeeded from lore:\n${draft}`
				: draft;
			attributes = {
				seededFrom: {
					chunkIds: seedChunks.map((c) => c.chunkId),
					confidence,
				},
			};
		}

		const entity = await entityService.create(db, {
			...pickStatBlock(input),
			campaignId: input.campaignId,
			name: input.name,
			type: input.type,
			description,
			dmNotes: input.dmNotes,
			attributes,
			linkedEntityId: input.linkedEntityId,
			parentEntityId: input.parentEntityId,
		});

		return { entity, citations, confidence, seeded };
	},

	async update(
		db: Database | Transaction,
		input: {
			id: string;
			campaignId: string;
			name?: string;
			type?: string;
			description?: string;
			dmNotes?: string;
			linkedEntityId?: string | null;
			parentEntityId?: string | null;
		} & StatBlockInput,
	) {
		const { id, campaignId, ...fields } = input;

		const updateData: Record<string, unknown> = {};
		if ("name" in fields) updateData.name = fields.name;
		if ("type" in fields) updateData.type = fields.type;
		if ("description" in fields) updateData.description = fields.description;
		if ("dmNotes" in fields) updateData.dmNotes = fields.dmNotes;
		if ("linkedEntityId" in fields)
			updateData.linkedEntityId = fields.linkedEntityId;
		if ("parentEntityId" in fields)
			updateData.parentEntityId = fields.parentEntityId;
		for (const field of STAT_BLOCK_FIELD_NAMES) {
			if (field in fields) updateData[field] = fields[field];
		}

		if (Object.keys(updateData).length === 0) {
			const rows = await db
				.select()
				.from(entities)
				.where(and(eq(entities.id, id), eq(entities.campaignId, campaignId)));
			const row = rows[0];
			if (!row) throw new NotFoundError("Entity", id);
			return row;
		}

		const writeRow = async (executor: Database | Transaction) => {
			const rows = await executor
				.update(entities)
				.set(updateData)
				.where(and(eq(entities.id, id), eq(entities.campaignId, campaignId)))
				.returning();

			if (rows.length === 0) {
				throw new NotFoundError("Entity", id);
			}
			return first(rows);
		};

		// Only a new parent can make a loop; clearing one needs no check.
		const { parentEntityId } = fields;
		if (!("linkedEntityId" in fields) && !parentEntityId) return writeRow(db);

		return db.transaction(async (tx) => {
			if (parentEntityId) {
				await entityService.assertValidParent(
					tx,
					campaignId,
					id,
					parentEntityId,
				);
			}
			if (!("linkedEntityId" in fields)) return writeRow(tx);

			// Symmetric link (T-171) — look up the current value first so both
			// sides stay in sync, including on clear (null).
			const newLinkedEntityId = fields.linkedEntityId as string | null;
			const currentRows = await tx
				.select()
				.from(entities)
				.where(and(eq(entities.id, id), eq(entities.campaignId, campaignId)));
			const current = currentRows[0];
			if (!current) throw new NotFoundError("Entity", id);

			// Clear the old target's back-pointer on any transition away from
			// it, not just on null.
			if (
				current.linkedEntityId &&
				current.linkedEntityId !== newLinkedEntityId
			) {
				await tx
					.update(entities)
					.set({ linkedEntityId: null })
					.where(eq(entities.id, current.linkedEntityId));
			}

			// New target may already have its own partner — clear that stale
			// back-pointer too, unless it already points back at us.
			if (newLinkedEntityId !== null) {
				const target = await entityService.getById(
					tx,
					campaignId,
					newLinkedEntityId,
				);
				if (target.linkedEntityId && target.linkedEntityId !== id) {
					await tx
						.update(entities)
						.set({ linkedEntityId: null })
						.where(eq(entities.id, target.linkedEntityId));
				}
			}

			const row = await writeRow(tx);

			if (newLinkedEntityId !== null) {
				await tx
					.update(entities)
					.set({ linkedEntityId: row.id })
					.where(eq(entities.id, newLinkedEntityId));
			}

			return row;
		});
	},

	/** Rejects a parent that is the entity itself or one of its descendants. */
	async assertValidParent(
		db: Database | Transaction,
		campaignId: string,
		entityId: string,
		parentEntityId: string,
	) {
		// Stored ids are lowercase; an input uuid needn't be.
		const self = entityId.toLowerCase();
		if (parentEntityId.toLowerCase() === self) {
			throw new ValidationError("An entity cannot be its own parent.");
		}

		let ancestor = await entityService.getById(db, campaignId, parentEntityId);
		// See Docs/implementation-notes.d/T-189.md.
		const visited = new Set([ancestor.id]);
		while (ancestor.parentEntityId && !visited.has(ancestor.parentEntityId)) {
			if (ancestor.parentEntityId === self) {
				throw new ValidationError(
					"That parent is inside this entity, so the move would create a loop.",
				);
			}
			visited.add(ancestor.parentEntityId);
			ancestor = await entityService.getById(
				db,
				campaignId,
				ancestor.parentEntityId,
			);
		}
	},

	async list(
		db: Database,
		campaignId: string,
		type?: string,
		includeArchived = false,
		opts?: { parentEntityId?: string },
	) {
		return db
			.select()
			.from(entities)
			.where(
				and(
					eq(entities.campaignId, campaignId),
					type ? eq(entities.type, type) : undefined,
					includeArchived ? undefined : eq(entities.status, "active"),
					opts?.parentEntityId !== undefined
						? eq(entities.parentEntityId, opts.parentEntityId)
						: undefined,
				),
			);
	},

	async getById(
		db: Database | Transaction,
		campaignId: string,
		entityId: string,
	) {
		const rows = await db
			.select()
			.from(entities)
			.where(
				and(eq(entities.id, entityId), eq(entities.campaignId, campaignId)),
			);
		const row = rows[0];
		if (!row) throw new NotFoundError("Entity", entityId);
		return row;
	},

	async getByName(
		db: Database,
		campaignId: string,
		name: string,
		includeArchived = false,
		parentEntityId?: string,
	) {
		return (
			await entityService.getByNameWithMatch(
				db,
				campaignId,
				name,
				includeArchived,
				parentEntityId,
			)
		).entity;
	},

	/** `getByName` plus how the row was matched. An exact name (see `normalizeName`) outranks every fuzzy one; `exactOnly` throws `NotFoundError` instead of falling back to fuzzy. */
	async getByNameWithMatch(
		db: Database,
		campaignId: string,
		name: string,
		includeArchived = false,
		parentEntityId?: string,
		exactOnly = false,
	) {
		const candidateRows = await db
			.select()
			.from(entities)
			.where(
				and(
					wordSimilarityCandidateFilter(campaignId, name, !includeArchived),
					parentEntityId !== undefined
						? eq(entities.parentEntityId, parentEntityId)
						: undefined,
				),
			);

		// By name, not by score: different names can share a trigram set.
		const exactRows = candidateRows.filter(
			(row) => normalizeName(row.name) === normalizeName(name),
		);
		const match = exactRows.length > 0 ? "exact" : "fuzzy";
		if (match === "fuzzy" && exactOnly) {
			throw new NotFoundError("Entity", name);
		}
		const scoreOf = (row: { name: string }) =>
			match === "exact" ? 1 : trigramSimilarity(name, row.name);

		// Every top-score tie, because a cross-parent tie must surface (G-053).
		const tied = topScoringRows(
			match === "exact" ? exactRows : candidateRows,
			scoreOf,
		);
		const [entity] = tied;
		if (!entity) throw new NotFoundError("Entity", name);

		// Scoped lookups already target one parent; ties there stay first-wins.
		if (
			parentEntityId === undefined &&
			new Set(tied.map((row) => row.parentEntityId)).size > 1
		) {
			throw new AmbiguousEntityError(
				tied.map((row) => ({
					id: row.id,
					name: row.name,
					type: row.type,
					parentEntityId: row.parentEntityId,
				})),
			);
		}

		return { entity, match, score: scoreOf(entity) } as const;
	},

	/** Active entity of one type whose name is `name` up to case, whitespace or a simple plural (see `isSameCreatureName`), or null — "no match" is an expected outcome for a caller deciding whether to create. Never throws on ties. */
	async findByNameAndType(
		db: Database,
		campaignId: string,
		name: string,
		type: EntityType,
	) {
		const candidateRows = await db
			.select()
			.from(entities)
			.where(
				and(
					eq(entities.campaignId, campaignId),
					eq(entities.type, type),
					eq(entities.status, "active"),
				),
			);
		// An exact name outranks a plural form of it.
		const [match] = topScoringRows(candidateRows, (row) => {
			if (normalizeName(row.name) === normalizeName(name)) return 1;
			return isSameCreatureName(row.name, name) ? 0.5 : 0;
		});
		return match ?? null;
	},

	/** Structured-extraction of creature groups from a DM's freeform encounter description. Never touches the DB. */
	async extractEncounterCreatures(
		description: string,
		llmService: Pick<LlmService, "callClaudeStructured"> = defaultLlmService,
	): Promise<ExtractedEncounterCreature[]> {
		if (!description.trim()) return [];

		const { data } = await llmService.callClaudeStructured<unknown>({
			prompt: `${ENCOUNTER_EXTRACTION_PROMPT_PREAMBLE}${ENCOUNTER_EXTRACTION_TEXT_MARKER}${description}`,
			schemaName: ENCOUNTER_EXTRACTION_SCHEMA_NAME,
			schema: ENCOUNTER_EXTRACTION_SCHEMA,
			schemaDescription:
				"Structured list of creature groups (name + count) extracted from an encounter description.",
		});

		const parsed = EncounterCreatureExtraction.safeParse(data);
		if (!parsed.success) {
			const reasons = parsed.error.issues.map(
				(issue) => `${issue.path.join(".")}: ${issue.message}`,
			);
			throw new ValidationError(
				`Could not read the creatures from that description (${reasons.join("; ")}). Rephrase it with a whole-number count for each creature.`,
			);
		}
		return parsed.data.creatures;
	},

	/** Also closes the entity's open party stint, atomically with the status change. */
	async archive(
		db: Database | Transaction,
		campaignId: string,
		entityId: string,
	) {
		const setArchived = async (executor: Database | Transaction) => {
			const rows = await executor
				.update(entities)
				.set({ status: "archived" })
				.where(
					and(eq(entities.id, entityId), eq(entities.campaignId, campaignId)),
				)
				.returning();
			const row = rows[0];
			if (!row) throw new NotFoundError("Entity", entityId);
			return row;
		};

		// No transaction without a stint to close: Docs/implementation-notes.d/T-201.md.
		const stint = await partyService.getOpenStint(db, campaignId, entityId);
		if (!stint) return setArchived(db);

		return db.transaction(async (tx) => {
			const row = await setArchived(tx);
			await partyService.closeForArchive(tx, { campaignId, entityId });
			return row;
		});
	},

	async unarchive(
		db: Database | Transaction,
		campaignId: string,
		entityId: string,
	) {
		const rows = await db
			.update(entities)
			.set({ status: "active" })
			.where(
				and(eq(entities.id, entityId), eq(entities.campaignId, campaignId)),
			)
			.returning();
		const row = rows[0];
		if (!row) throw new NotFoundError("Entity", entityId);
		return row;
	},

	async countByCampaign(db: Database, campaignId: string): Promise<number> {
		const result = await db.execute<{ count: string }>(
			sql`SELECT count(*)::int AS count FROM entities WHERE campaign_id = ${campaignId}`,
		);
		return Number((result[0] as { count: string } | undefined)?.count ?? 0);
	},

	/**
	 * Append a deterministic excerpt to an entity's description (append, never
	 * overwrite) — the log_session consolidation step's write path.
	 */
	async appendToDescription(
		db: Database | Transaction,
		entityId: string,
		note: string,
	) {
		const rows = await db
			.select({ description: entities.description })
			.from(entities)
			.where(eq(entities.id, entityId));
		const row = rows[0];
		if (!row) throw new NotFoundError("Entity", entityId);

		const updated = appendWithSeparator(row.description, note);

		const updatedRows = await db
			.update(entities)
			.set({ description: updated })
			.where(eq(entities.id, entityId))
			.returning();
		return first(updatedRows);
	},

	/**
	 * Append a deterministic note to an entity's DM-only `dmNotes` field
	 * (append, never overwrite) — exact structural mirror of
	 * `appendToDescription`, but reading/writing `dmNotes` instead of
	 * `description` (T-161, G-032).
	 */
	async appendToDmNotes(
		db: Database | Transaction,
		entityId: string,
		note: string,
	) {
		const rows = await db
			.select({ dmNotes: entities.dmNotes })
			.from(entities)
			.where(eq(entities.id, entityId));
		const row = rows[0];
		if (!row) throw new NotFoundError("Entity", entityId);

		const updated = appendWithSeparator(row.dmNotes, note);

		const updatedRows = await db
			.update(entities)
			.set({ dmNotes: updated })
			.where(eq(entities.id, entityId))
			.returning();
		return first(updatedRows);
	},
};
