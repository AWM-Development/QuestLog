import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Constant-time string equality. Comparing raw strings with `!==` (or
 * `crypto.timingSafeEqual` on differently-sized buffers, which throws) lets
 * an attacker recover the passphrase byte-by-byte / its length from response
 * timing. Hashing both sides to a fixed 32-byte digest first sidesteps the
 * length-mismatch throw entirely while keeping the comparison itself
 * constant-time.
 */
export function timingSafeStringEqual(a: string, b: string): boolean {
	const hashA = createHash("sha256").update(a).digest();
	const hashB = createHash("sha256").update(b).digest();
	return timingSafeEqual(hashA, hashB);
}
