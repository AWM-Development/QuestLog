import type { PullDetails } from "./pulls.js";

/** An open PR into develop by Alex, with whatever a test changes. */
export function pull(
	fields: Partial<PullDetails> & { number: number },
): PullDetails {
	return {
		title: `T-000: pr ${fields.number}`,
		head: "feat/m/x",
		base: "develop",
		state: "open",
		mergedAt: null,
		sameRepo: true,
		draft: false,
		author: "alex",
		createdAt: "2026-12-24T09:05:00Z",
		sha: `sha${fields.number}`,
		url: `https://github.com/o/r/pull/${fields.number}`,
		...fields,
	};
}
