import { describe, expect, it } from "vitest";
import { type ReviewSources, readiness } from "./pr-readiness.js";
import type { PullDetails } from "./pulls.js";

const SHA = "a".repeat(40);
const pr = { number: 7, sha: SHA } as PullDetails;

function reasonFor(body: string): string {
	const sources: ReviewSources = {
		me: () => "alex",
		comments: () => [{ author: "alex", body }],
		checks: () => [],
	};
	const result = readiness(pr, "alex", sources);
	return result.ready ? "ready" : result.reason;
}

describe("readiness, the review", () => {
	it("counts a failed verdict as failed, whatever else the comment says", () => {
		expect(
			reasonFor(`Ready to merge: ${SHA}\n\nReviewed commit: ${SHA}\nFAIL`),
		).toContain("review failed");
		expect(reasonFor(`Ready to merge: ${SHA}\n\nFAIL`)).toContain(
			"review failed",
		);
	});

	it.each([
		`Ready to merge: ${SHA}`,
		`Reviewed commit: ${SHA}\nPASS`,
		`Reviewed commit: ${SHA}\nPASS-WITH-NOTES`,
	])("accepts a passed review: %s", (body) => {
		expect(reasonFor(body)).not.toContain("review");
	});
});
