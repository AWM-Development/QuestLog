import { apiFetch } from "../../lib/api-fetch.js";

const UNREACHABLE = "Couldn't reach the server. Check your connection.";

async function request(address: string, init?: RequestInit) {
	try {
		return await apiFetch(address, init);
	} catch {
		throw new Error(UNREACHABLE);
	}
}

function serverFailure(action: string, response: Response) {
	return new Error(
		`The server couldn't ${action} (status ${response.status}). Try again.`,
	);
}

export async function fetchSignedIn(): Promise<boolean> {
	const response = await request("/api/auth/session");
	if (!response.ok) throw serverFailure("check your sign-in", response);
	const body = (await response.json().catch(() => null)) as {
		signedIn?: unknown;
	} | null;
	if (typeof body?.signedIn !== "boolean") {
		throw serverFailure("check your sign-in", response);
	}
	return body.signedIn;
}

export async function signIn(passphrase: string): Promise<void> {
	const response = await request("/api/auth/sign-in", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ passphrase }),
	});
	if (response.status === 401) throw new Error("That passphrase is wrong.");
	if (response.status === 429) {
		const seconds = Number(response.headers.get("retry-after"));
		const minutes = Math.max(1, Math.ceil(seconds / 60));
		throw new Error(
			`Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
		);
	}
	if (!response.ok) throw serverFailure("sign you in", response);
}

export async function signOut(): Promise<void> {
	const response = await request("/api/auth/sign-out", { method: "POST" });
	if (!response.ok) throw serverFailure("sign you out", response);
}
