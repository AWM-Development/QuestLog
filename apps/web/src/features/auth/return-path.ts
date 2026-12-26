/** The address to open after sign-in: `path` if it stays on this site, else `/`. */
export function safeReturnPath(path: string | null): string {
	if (!path?.startsWith("/")) return "/";
	const { origin, pathname, search, hash } = new URL(
		path,
		window.location.origin,
	);
	// Judged and returned as the router will read it, not as it was written.
	const onThisSite =
		origin === window.location.origin && !pathname.startsWith("//");
	return onThisSite ? pathname + search + hash : "/";
}
