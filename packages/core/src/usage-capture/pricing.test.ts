import { describe, expect, it } from "vitest";
import { priceMessage } from "./pricing.js";

const none = {
	inputTokens: 0,
	outputTokens: 0,
	cacheCreationInputTokens: 0,
	cacheCreation5mTokens: 0,
	cacheCreation1hTokens: 0,
	cacheReadInputTokens: 0,
};

/** 1k of each bucket, so a model's price is the sum of its five per-MTok rates over 1000. */
const each = {
	inputTokens: 1000,
	outputTokens: 1000,
	cacheCreationInputTokens: 2000,
	cacheCreation5mTokens: 1000,
	cacheCreation1hTokens: 1000,
	cacheReadInputTokens: 1000,
};

describe("priceMessage", () => {
	it.each([
		["claude-opus-5-6", 4 + 20 + 5 + 8 + 0.2],
		["claude-sonnet-5-6", 2 + 10 + 2.5 + 4 + 0.1],
		["claude-sonnet-5", 2 + 10 + 2.5 + 4 + 0.2],
		["claude-haiku-5-5", 0.1 + 0.5 + 0.125 + 0.2 + 0.01],
	])("prices %s at its published rates", (model, perMTokSum) => {
		expect(priceMessage(each, model)).toBeCloseTo(perMTokSum / 1000, 9);
	});

	it("keeps Haiku 5.5's lower tier for a prompt of exactly 100K", () => {
		const prompt = {
			...none,
			inputTokens: 40_000,
			cacheCreationInputTokens: 20_000,
			cacheCreation5mTokens: 20_000,
			cacheReadInputTokens: 40_000,
			outputTokens: 1_000_000,
		};

		expect(priceMessage(prompt, "claude-haiku-5-5")).toBeCloseTo(
			0.004 + 0.0025 + 0.0004 + 0.5,
			9,
		);
	});

	it("charges every bucket at Haiku 5.5's higher tier one token over 100K", () => {
		const prompt = {
			...none,
			inputTokens: 1,
			cacheReadInputTokens: 100_000,
			outputTokens: 1_000_000,
		};

		expect(priceMessage(prompt, "claude-haiku-5-5")).toBeCloseTo(
			0.0000005 + 0.005 + 2.5,
			9,
		);
	});

	it("returns null for a model with no rate", () => {
		expect(priceMessage(each, "claude-sonnet-5-5")).toBeNull();
		expect(priceMessage(each, null)).toBeNull();
	});
});
