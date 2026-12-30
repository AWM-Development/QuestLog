import {
	chunkCorrections,
	chunks,
	sources,
	writeRequests,
} from "@questlog/core/db/schema/index.js";
import {
	basisVector,
	deleteCampaignTree,
} from "@questlog/core/db/test-helpers.js";
import { campaignService } from "@questlog/core/services/campaign.service.js";
import { entityService } from "@questlog/core/services/entity.service.js";
import { sourceService } from "@questlog/core/services/source.service.js";
import {
	type StorageProvider,
	createMemoryStorage,
} from "@questlog/core/services/storage.service.js";
import { writeRequestService } from "@questlog/core/services/write-request.service.js";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	connectedClient,
	createMockFetch,
	db,
	parse,
} from "../test-helpers.js";

// The delete opens its own transaction, so: real rows, FK-safe cleanup.
describe("delete_source / confirm_delete_source tools", () => {
	const STORAGE_KEY = "uploads/primer.md";
	const CORRECTION = "The duke is alive.";

	let campaignId: string;
	let sourceId: string;
	let entityId: string;
	let correctionId: string;
	let storage: StorageProvider;

	async function addCorrection() {
		const [chunk] = await db
			.insert(chunks)
			.values({
				campaignId,
				sourceId,
				content: CORRECTION,
				embedding: basisVector(0),
			})
			.returning();
		const [correction] = await db
			.insert(chunkCorrections)
			.values({
				campaignId,
				correctionText: CORRECTION,
				createdChunkIds: [chunk?.id as string],
			})
			.returning();
		return correction?.id as string;
	}

	beforeEach(async () => {
		const campaign = await campaignService.create(db, {
			name: "Ashfall Primer Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
		const source = await sourceService.create(db, {
			campaignId,
			name: "primer.md",
			type: "markdown",
			sizeBytes: 10,
			hash: null,
		});
		sourceId = source.id;
		storage = createMemoryStorage();
		await storage.saveFile({
			storageKey: STORAGE_KEY,
			content: Buffer.from("The duke is dead."),
		});
		await sourceService.setStorageKey(db, sourceId, STORAGE_KEY);
		const entity = await entityService.create(db, {
			campaignId,
			name: "Duke Aldric",
			type: "npc",
			sourceId,
		});
		entityId = entity.id;
		correctionId = await addCorrection();
	});

	afterEach(async () => {
		vi.restoreAllMocks();
		await deleteCampaignTree(db, campaignId);
	});

	async function connect() {
		const client = await connectedClient(
			createMockFetch(basisVector(0)),
			undefined,
			{ storage },
		);
		return (name: string, args: Record<string, unknown>) =>
			client.callTool({ name, arguments: args });
	}

	async function rows() {
		return {
			sources: await db
				.select()
				.from(sources)
				.where(eq(sources.campaignId, campaignId)),
			chunks: await db
				.select()
				.from(chunks)
				.where(eq(chunks.campaignId, campaignId)),
			corrections: await db
				.select()
				.from(chunkCorrections)
				.where(eq(chunkCorrections.campaignId, campaignId)),
		};
	}

	it("previews what would go and changes nothing", async () => {
		const call = await connect();
		const before = await rows();

		const result = await call("delete_source", { campaignId, sourceId });

		expect(result.isError).toBeFalsy();
		const { token, preview } = parse(result);
		expect(preview).toMatchObject({
			source: { id: sourceId, name: "primer.md", status: "pending" },
			chunkCount: 1,
			entities: [{ id: entityId, name: "Duke Aldric", type: "npc" }],
			corrections: [{ id: correctionId, correctionText: CORRECTION }],
		});
		expect(await rows()).toEqual(before);
		await expect(storage.getFileBuffer(STORAGE_KEY)).resolves.toBeDefined();
		const requests = await db
			.select()
			.from(writeRequests)
			.where(eq(writeRequests.campaignId, campaignId));
		expect(requests.map((r) => r.id)).toEqual([token]);
	});

	it("deletes the source and its file on confirm, once", async () => {
		const call = await connect();
		const { token } = parse(
			await call("delete_source", { campaignId, sourceId }),
		);

		const confirmed = await call("confirm_delete_source", { token });

		expect(confirmed.isError).toBeFalsy();
		expect(parse(confirmed)).toEqual({
			id: sourceId,
			name: "primer.md",
			chunkCount: 1,
			unlinkedEntityIds: [entityId],
			removedCorrectionIds: [correctionId],
		});
		await expect(storage.getFileBuffer(STORAGE_KEY)).rejects.toThrow();
		expect(parse(await call("list_sources", { campaignId }))).toEqual({
			sources: [],
		});
		const lore = await call("query_lore", { campaignId, query: CORRECTION });
		expect(lore.isError).toBeFalsy();
		expect(JSON.stringify(lore.content)).not.toContain(CORRECTION);

		const again = await call("confirm_delete_source", { token });
		expect(parse(again).error.code).toBe("NOT_FOUND");
	});

	it("refuses when a correction appeared after the preview, deleting nothing", async () => {
		const call = await connect();
		const { token } = parse(
			await call("delete_source", { campaignId, sourceId }),
		);
		await addCorrection();
		const before = await rows();

		const result = await call("confirm_delete_source", { token });

		expect(parse(result).error.code).toBe("VALIDATION_ERROR");
		expect(await rows()).toEqual(before);
		await expect(storage.getFileBuffer(STORAGE_KEY)).resolves.toBeDefined();
	});

	it("succeeds and logs when the stored file cannot be removed", async () => {
		storage.deleteFile = vi.fn().mockRejectedValue(new Error("disk gone"));
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		const call = await connect();
		const { token } = parse(
			await call("delete_source", { campaignId, sourceId }),
		);

		const result = await call("confirm_delete_source", { token });

		expect(result.isError).toBeFalsy();
		expect(storage.deleteFile).toHaveBeenCalledWith(STORAGE_KEY);
		expect(log).toHaveBeenCalled();
		expect((await rows()).sources).toEqual([]);
	});

	it("leaves a pending ingest_entities token for the source not found", async () => {
		const { token: ingestToken } = await writeRequestService.createPreview(db, {
			campaignId,
			toolName: "ingest_entities",
			payload: { campaignId, sourceId, candidates: [] },
		});
		const call = await connect();
		const { token } = parse(
			await call("delete_source", { campaignId, sourceId }),
		);
		await call("confirm_delete_source", { token });

		const result = await call("confirm_ingest_entities", {
			token: ingestToken,
		});

		expect(parse(result).error.code).toBe("NOT_FOUND");
	});

	it("returns NOT_FOUND for another campaign's source", async () => {
		const other = await campaignService.create(db, {
			name: "Other",
			theme: "sci-fi",
		});
		const call = await connect();

		const result = await call("delete_source", {
			campaignId: other.id,
			sourceId,
		});

		expect(parse(result).error.code).toBe("NOT_FOUND");
		await deleteCampaignTree(db, other.id);
	});
});
