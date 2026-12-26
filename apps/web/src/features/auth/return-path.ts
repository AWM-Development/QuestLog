/** The address to open after sign-in: `path` if it stays on this site, else `/`. */
export function safeReturnPath(path: string | null): string {
	// Browsers drop tabs and newlines from addresses, so "/\t/host" means "//host".
	const onThisSite =
		path !== null && /^\/(?![/\\])/.test(path) && !/[\t\n\r]/.test(path);
	return onThisSite ? path : "/";
}
