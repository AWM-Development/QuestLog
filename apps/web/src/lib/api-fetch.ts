const signedOutListeners = new Set<() => void>();

/** Calls `listener` whenever the API says the website session has ended. */
export function onSignedOut(listener: () => void): () => void {
	signedOutListeners.add(listener);
	return () => {
		signedOutListeners.delete(listener);
	};
}

const signedInListeners = new Set<() => void>();

/** Calls `listener` when the user signs in again over an ended session. */
export function onSignedIn(listener: () => void): () => void {
	signedInListeners.add(listener);
	return () => {
		signedInListeners.delete(listener);
	};
}

export function notifySignedIn() {
	for (const listener of signedInListeners) listener();
}

/** `fetch` for the API's own addresses, reporting an ended session. */
export async function apiFetch(
	input: string | URL | Request,
	init?: RequestInit,
): Promise<Response> {
	const response = await fetch(input, init);
	if (response.status === 401 && !isAuthAddress(input)) {
		for (const listener of signedOutListeners) listener();
	}
	return response;
}

/** A 401 from sign-in itself means a wrong passphrase, not an ended session. */
function isAuthAddress(input: string | URL | Request) {
	const url = input instanceof Request ? input.url : String(input);
	const { pathname } = new URL(url, window.location.origin);
	return pathname.startsWith("/api/auth/");
}
