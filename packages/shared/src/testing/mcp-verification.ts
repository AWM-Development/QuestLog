import { createHash, randomBytes } from "node:crypto";
// A relative data import: @questlog/mcp depends on this package, not the reverse.
import contract from "../../../mcp/src/contract/tools.snapshot.json" with {
	type: "json",
};

/** Rejects with a labeled timeout error if `promise` doesn't settle in time — used by manual MCP smoke/verification scripts (`apps/server/scripts`, `apps/mcp-stdio/scripts`) to fail fast on a hung handshake or tool call instead of blocking forever. */
export function withTimeout<T>(
	promise: Promise<T>,
	label: string,
	timeoutMs: number,
): Promise<T> {
	return Promise.race([
		promise,
		new Promise<T>((_, reject) => {
			setTimeout(
				() => reject(new Error(`Timed out after ${timeoutMs}ms: ${label}`)),
				timeoutMs,
			);
		}),
	]);
}

/** A fresh PKCE code_verifier/code_challenge (S256) pair, for scripts that drive the MCP OAuth `/authorize` flow directly rather than through a real browser redirect. */
export function makePkcePair(): {
	codeVerifier: string;
	codeChallenge: string;
} {
	const codeVerifier = randomBytes(32).toString("base64url");
	const codeChallenge = createHash("sha256")
		.update(codeVerifier)
		.digest("base64url");
	return { codeVerifier, codeChallenge };
}

/** Every tool the server serves, for the smoke scripts. */
export const EXPECTED_TOOLS = contract.map((tool) => tool.name);
