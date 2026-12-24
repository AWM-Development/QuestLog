const MAX_PER_CLIENT = 10;
const CLIENT_WINDOW_MS = 15 * 60 * 1000;
const MAX_TOTAL = 100;
const TOTAL_WINDOW_MS = 60 * 60 * 1000;

export type AttemptLimiter = ReturnType<typeof createAttemptLimiter>;

/**
 * In-memory count of failed attempts, per client and in total, over sliding
 * windows. To keep the limit exact, call `retryAfterSeconds` and
 * `recordFailure` with no `await` between them.
 */
export function createAttemptLimiter({
	now = Date.now,
}: { now?: () => number } = {}) {
	const byClient = new Map<string, number[]>();
	let total: number[] = [];

	function dropExpired(at: number) {
		total = total.filter((time) => at - time < TOTAL_WINDOW_MS);
		for (const [key, times] of byClient) {
			const live = times.filter((time) => at - time < CLIENT_WINDOW_MS);
			if (live.length > 0) byClient.set(key, live);
			else byClient.delete(key);
		}
	}

	/** Milliseconds until the count is below `max` again; 0 if it already is. */
	function waitMs(times: number[], max: number, windowMs: number, at: number) {
		const blocking = times[times.length - max];
		return blocking === undefined ? 0 : blocking + windowMs - at;
	}

	return {
		/** 0 when another attempt is allowed. */
		retryAfterSeconds(key: string): number {
			const at = now();
			dropExpired(at);
			const wait = Math.max(
				waitMs(byClient.get(key) ?? [], MAX_PER_CLIENT, CLIENT_WINDOW_MS, at),
				waitMs(total, MAX_TOTAL, TOTAL_WINDOW_MS, at),
			);
			return Math.ceil(wait / 1000);
		},
		recordFailure(key: string) {
			const at = now();
			dropExpired(at);
			byClient.set(key, [...(byClient.get(key) ?? []), at]);
			total.push(at);
		},
		/** Clears one client's count. The total is unchanged. */
		clear(key: string) {
			byClient.delete(key);
		},
		trackedClients: () => byClient.size,
	};
}
