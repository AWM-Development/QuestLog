/** The address to open after sign-in: `path` if it stays on this site, else `/`. */
export function safeReturnPath(path: string | null): string {
	if (!path?.startsWith("/")) return "/";
	let url: URL;
	try {
		url = new URL(path, window.location.origin);
	} catch {
		return "/";
	}
	const onThisSite =
		url.origin === window.location.origin && !url.pathname.startsWith("//");
	return onThisSite ? url.pathname + url.search + url.hash : "/";
}
