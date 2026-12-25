import { createHash, randomBytes } from "node:crypto";

export function generateOpaqueToken(): string {
	return randomBytes(32).toString("base64url");
}

/** SHA-256 hash of a bearer secret (OAuth code or token, web session) — these are stored hashed, never raw. */
export function hashSecret(raw: string): string {
	return createHash("sha256").update(raw).digest("hex");
}
