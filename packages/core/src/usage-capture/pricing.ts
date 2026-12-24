import type { TokenCounts } from "./usage-summary.js";

export interface PricingRates {
	inputPerMTok: number;
	outputPerMTok: number;
	cacheWrite5mMultiplier: number;
	cacheWrite1hMultiplier: number;
	cacheReadMultiplier: number;
}

// USD per MTok from https://platform.claude.com/docs/en/about-claude/pricing, read 2026-12-24.
// A theoretical cost estimate for a Pro-plan account, not a real charge.
function rates(
	inputPerMTok: number,
	outputPerMTok: number,
	cacheReadMultiplier = 0.1,
): PricingRates {
	return {
		inputPerMTok,
		outputPerMTok,
		cacheWrite5mMultiplier: 1.25,
		cacheWrite1hMultiplier: 2,
		cacheReadMultiplier,
	};
}

const MODEL_RATES: Record<string, PricingRates> = {
	"claude-opus-5-6": rates(4, 20, 0.05),
	"claude-sonnet-5-6": rates(2, 10, 0.05),
	"claude-sonnet-5": rates(2, 10),
	"claude-haiku-5-5": rates(0.1, 0.5),
};

/** Haiku 5.5 charges a request whose whole prompt, cached parts included, is over the threshold at these. */
const LONG_PROMPT_RATES: Record<string, PricingRates> = {
	"claude-haiku-5-5": rates(0.5, 2.5),
};
const LONG_PROMPT_TOKENS = 100_000;

/** Prices each cache-write bucket at its own TTL multiplier — the transcript's own ephemeral_5m/1h split (see usage-summary.ts), not a guessed default. */
function computeCost(tokens: TokenCounts, rates: PricingRates): number {
	const inputCost = (tokens.inputTokens / 1_000_000) * rates.inputPerMTok;
	const outputCost = (tokens.outputTokens / 1_000_000) * rates.outputPerMTok;
	const cacheWriteCost =
		(tokens.cacheCreation5mTokens / 1_000_000) *
			rates.inputPerMTok *
			rates.cacheWrite5mMultiplier +
		(tokens.cacheCreation1hTokens / 1_000_000) *
			rates.inputPerMTok *
			rates.cacheWrite1hMultiplier;
	const cacheReadCost =
		(tokens.cacheReadInputTokens / 1_000_000) *
		rates.inputPerMTok *
		rates.cacheReadMultiplier;

	return inputCost + outputCost + cacheWriteCost + cacheReadCost;
}

/** One request's cost in USD. Null for a model with no rate here — never approximated by another model's. */
export function priceMessage(
	tokens: TokenCounts,
	model: string | null,
): number | null {
	const base = MODEL_RATES[model ?? ""];
	if (!base) return null;
	const promptTokens =
		tokens.inputTokens +
		tokens.cacheCreation5mTokens +
		tokens.cacheCreation1hTokens +
		tokens.cacheReadInputTokens;
	const long =
		promptTokens > LONG_PROMPT_TOKENS
			? LONG_PROMPT_RATES[model ?? ""]
			: undefined;
	return computeCost(tokens, long ?? base);
}
