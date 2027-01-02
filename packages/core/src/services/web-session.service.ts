import { and, eq, gt, lte } from "drizzle-orm";
import type { Database } from "../db/index.js";
import { webSessions } from "../db/schema/index.js";
import { generateOpaqueToken, hashSecret } from "../lib/secrets.js";

const DAY_MS = 24 * 60 * 60 * 1000;
export const WEB_SESSION_TTL_MS = 30 * DAY_MS;
/** A session is extended only once this much of its life has been used. */
const RENEW_AFTER_MS = DAY_MS;

const expiryFrom = (now: Date) => new Date(now.getTime() + WEB_SESSION_TTL_MS);

export const webSessionService = {
	/** The returned secret is stored nowhere: only its hash is. */
	async create(db: Database, generation: number, now = new Date()) {
		await db.delete(webSessions).where(lte(webSessions.expiresAt, now));
		const secret = generateOpaqueToken();
		const expiresAt = expiryFrom(now);
		await db.insert(webSessions).values({
			secretHash: hashSecret(secret),
			expiresAt,
			passphraseGeneration: generation,
		});
		return { secret, expiresAt };
	},

	/**
	 * Null if the session is unknown, expired or from another passphrase. Using a
	 * session can extend it.
	 */
	async check(
		db: Database,
		generation: number,
		secret: string,
		now = new Date(),
	) {
		const secretHash = hashSecret(secret);
		const rows = await db
			.select({ expiresAt: webSessions.expiresAt })
			.from(webSessions)
			.where(
				and(
					eq(webSessions.secretHash, secretHash),
					eq(webSessions.passphraseGeneration, generation),
					gt(webSessions.expiresAt, now),
				),
			);
		const session = rows[0];
		if (!session) return null;

		const extended = expiryFrom(now);
		if (extended.getTime() - session.expiresAt.getTime() <= RENEW_AFTER_MS) {
			return { expiresAt: session.expiresAt, renewed: false };
		}
		await db
			.update(webSessions)
			.set({ expiresAt: extended })
			.where(eq(webSessions.secretHash, secretHash));
		return { expiresAt: extended, renewed: true };
	},

	async delete(db: Database, secret: string) {
		await db
			.delete(webSessions)
			.where(eq(webSessions.secretHash, hashSecret(secret)));
	},
};
