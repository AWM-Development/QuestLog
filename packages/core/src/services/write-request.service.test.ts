import { sql } from "drizzle-orm";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { createTestDb, deleteCampaignTree } from "../db/test-helpers.js";
import { NotFoundError, ValidationError } from "../lib/errors.js";
import { campaignService } from "./campaign.service.js";
import { writeRequestService } from "./write-request.service.js";

const { db, close } = createTestDb();

afterAll(async () => {
	await close();
});

describe("writeRequestService", () => {
	let campaignId: string;

	beforeEach(async () => {
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await deleteCampaignTree(db, campaignId);
	});

	async function insertExpiredRequest(payload: unknown = { foo: "bar" }) {
		const rows = await db.execute(sql`
      INSERT INTO write_requests (campaign_id, tool_name, payload, expires_at)
      VALUES (${campaignId}, ${"log_session"}, ${JSON.stringify(payload)}::jsonb, now() - interval '1 minute')
      RETURNING id
    `);
		return (rows[0] as { id: string }).id;
	}

	describe("createPreview + confirm", () => {
		it("calls applyFn exactly once and returns its result, without calling it at createPreview time", async () => {
			const applyFn = vi.fn().mockResolvedValue({ sessionId: "abc123" });

			const preview = await writeRequestService.createPreview(db, {
				campaignId,
				toolName: "log_session",
				payload: { content: "the party arrives in town" },
			});

			expect(preview.token).toBeDefined();
			expect(preview.payload).toEqual({
				content: "the party arrives in town",
			});
			expect(preview.expiresAt).toBeInstanceOf(Date);
			expect(applyFn).not.toHaveBeenCalled();

			const result = await writeRequestService.confirm(
				db,
				preview.token,
				"log_session",
				applyFn,
			);

			expect(applyFn).toHaveBeenCalledTimes(1);
			expect(applyFn.mock.calls[0]?.[1]).toEqual({
				content: "the party arrives in town",
			});
			expect(result).toEqual({ sessionId: "abc123" });
		});

		it("throws NotFoundError on a second confirm with the same token, without calling applyFn again", async () => {
			const applyFn = vi.fn().mockResolvedValue({ ok: true });
			const preview = await writeRequestService.createPreview(db, {
				campaignId,
				toolName: "log_session",
				payload: { content: "session content" },
			});

			await writeRequestService.confirm(
				db,
				preview.token,
				"log_session",
				applyFn,
			);
			expect(applyFn).toHaveBeenCalledTimes(1);

			await expect(
				writeRequestService.confirm(db, preview.token, "log_session", applyFn),
			).rejects.toThrow(NotFoundError);
			expect(applyFn).toHaveBeenCalledTimes(1);
		});
	});

	describe("confirm with an unknown token", () => {
		it("throws NotFoundError without calling applyFn", async () => {
			const applyFn = vi.fn();
			const fakeToken = "00000000-0000-0000-0000-000000000000";

			await expect(
				writeRequestService.confirm(db, fakeToken, "log_session", applyFn),
			).rejects.toThrow(NotFoundError);
			expect(applyFn).not.toHaveBeenCalled();
		});
	});

	describe("expired rows", () => {
		it("getPending treats an expired row as not-found", async () => {
			const id = await insertExpiredRequest();
			await expect(writeRequestService.getPending(db, id)).rejects.toThrow(
				NotFoundError,
			);
		});

		it("confirm treats an expired row as not-found and does not call applyFn", async () => {
			const id = await insertExpiredRequest();
			const applyFn = vi.fn();

			await expect(
				writeRequestService.confirm(db, id, "log_session", applyFn),
			).rejects.toThrow(NotFoundError);
			expect(applyFn).not.toHaveBeenCalled();
		});
	});

	describe("a token from another tool", () => {
		it("names the tool to confirm with and leaves the token usable by it", async () => {
			const applyFn = vi.fn().mockResolvedValue({ ok: true });
			const preview = await writeRequestService.createPreview(db, {
				campaignId,
				toolName: "log_session",
				payload: { content: "session content" },
			});

			const wrong = writeRequestService.confirm(
				db,
				preview.token,
				"generate_encounter",
				applyFn,
			);
			await expect(wrong).rejects.toThrow(ValidationError);
			await expect(wrong).rejects.toThrow(
				"This token is from log_session. Confirm it with confirm_log_session.",
			);
			expect(applyFn).not.toHaveBeenCalled();

			await expect(
				writeRequestService.confirm(db, preview.token, "log_session", applyFn),
			).resolves.toEqual({ ok: true });
		});

		it.each(["log_session", "generate_encounter"])(
			"gives NotFoundError for an expired or used token when %s asks",
			async (toolName) => {
				const applyFn = vi.fn().mockResolvedValue({ ok: true });
				const expired = await insertExpiredRequest();
				const used = await writeRequestService.createPreview(db, {
					campaignId,
					toolName: "log_session",
					payload: {},
				});
				await writeRequestService.confirm(
					db,
					used.token,
					"log_session",
					applyFn,
				);
				applyFn.mockClear();

				for (const token of [expired, used.token]) {
					await expect(
						writeRequestService.confirm(db, token, toolName, applyFn),
					).rejects.toThrow(NotFoundError);
				}
				expect(applyFn).not.toHaveBeenCalled();
			},
		);
	});

	describe("concurrent confirm calls on the same token", () => {
		it("does not double-apply when two confirm calls race for the same token", async () => {
			// A dedicated multi-connection client is required here: createTestDb()
			// defaults to { max: 1 }, which serializes all queries onto one
			// physical connection and would mask a real cross-connection race.
			const { db: concurrentDb, close } = createTestDb({ max: 5 });

			try {
				const preview = await writeRequestService.createPreview(concurrentDb, {
					campaignId,
					toolName: "log_session",
					payload: { content: "race" },
				});

				const applyFn = vi.fn().mockImplementation(async () => {
					await new Promise((resolve) => setTimeout(resolve, 50));
					return { ok: true };
				});

				const results = await Promise.allSettled([
					writeRequestService.confirm(
						concurrentDb,
						preview.token,
						"log_session",
						applyFn,
					),
					writeRequestService.confirm(
						concurrentDb,
						preview.token,
						"log_session",
						applyFn,
					),
				]);

				const fulfilled = results.filter((r) => r.status === "fulfilled");
				const rejected = results.filter((r) => r.status === "rejected");

				expect(fulfilled).toHaveLength(1);
				expect(rejected).toHaveLength(1);
				expect(applyFn).toHaveBeenCalledTimes(1);
			} finally {
				await close();
			}
		});
	});

	describe("when applyFn throws", () => {
		it("leaves the row unconfirmed so a retry against the same token is possible", async () => {
			const preview = await writeRequestService.createPreview(db, {
				campaignId,
				toolName: "log_session",
				payload: { content: "will fail" },
			});
			const failingApplyFn = vi.fn().mockRejectedValue(new Error("boom"));

			await expect(
				writeRequestService.confirm(
					db,
					preview.token,
					"log_session",
					failingApplyFn,
				),
			).rejects.toThrow("boom");

			const rows = await db.execute(sql`
        SELECT confirmed_at FROM write_requests WHERE id = ${preview.token}
      `);
			expect(
				(rows[0] as { confirmed_at: Date | null }).confirmed_at,
			).toBeNull();

			// retry succeeds against the same token
			const retryApplyFn = vi.fn().mockResolvedValue({ ok: true });
			const result = await writeRequestService.confirm(
				db,
				preview.token,
				"log_session",
				retryApplyFn,
			);
			expect(result).toEqual({ ok: true });
		});

		it("clears claimed_at (not confirmed_at) so the token isn't left permanently claimed", async () => {
			const preview = await writeRequestService.createPreview(db, {
				campaignId,
				toolName: "log_session",
				payload: { content: "will fail again" },
			});
			const failingApplyFn = vi.fn().mockRejectedValue(new Error("boom"));

			await expect(
				writeRequestService.confirm(
					db,
					preview.token,
					"log_session",
					failingApplyFn,
				),
			).rejects.toThrow("boom");

			const rows = await db.execute(sql`
        SELECT claimed_at, confirmed_at FROM write_requests WHERE id = ${preview.token}
      `);
			const row = rows[0] as {
				claimed_at: Date | null;
				confirmed_at: Date | null;
			};
			expect(row.claimed_at).toBeNull();
			expect(row.confirmed_at).toBeNull();
		});
	});

	describe("claim step", () => {
		it("claims the row (sets claimed_at) atomically before applyFn runs, ahead of setting confirmed_at", async () => {
			// A dedicated connection is required to observe row state mid-applyFn:
			// createTestDb() defaults to { max: 1 }, so a query issued against the
			// same connection while confirm()'s own transaction is in flight would
			// queue behind it and never resolve until the transaction ends.
			const { db: observerDb, close } = createTestDb({ max: 5 });

			try {
				const preview = await writeRequestService.createPreview(db, {
					campaignId,
					toolName: "log_session",
					payload: { content: "claim check" },
				});

				let sawDuringApplyFn:
					| { claimed_at: Date | null; confirmed_at: Date | null }
					| undefined;
				const applyFn = vi.fn().mockImplementation(async () => {
					const rows = await observerDb.execute(sql`
            SELECT claimed_at, confirmed_at FROM write_requests WHERE id = ${preview.token}
          `);
					sawDuringApplyFn = rows[0] as {
						claimed_at: Date | null;
						confirmed_at: Date | null;
					};
					return { ok: true };
				});

				await writeRequestService.confirm(
					db,
					preview.token,
					"log_session",
					applyFn,
				);

				expect(sawDuringApplyFn?.claimed_at).not.toBeNull();
				expect(sawDuringApplyFn?.confirmed_at).toBeNull();
			} finally {
				await close();
			}
		});
	});
});
