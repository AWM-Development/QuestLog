import { priceMessage } from "./pricing.js";

export interface TokenCounts {
	inputTokens: number;
	outputTokens: number;
	/** Sum of the two buckets below — kept for display; pricing reads the split fields instead. */
	cacheCreationInputTokens: number;
	cacheCreation5mTokens: number;
	cacheCreation1hTokens: number;
	cacheReadInputTokens: number;
}

export interface TokenTotals extends TokenCounts {
	/** Each message priced by the model it used; unpriced messages add nothing. */
	costUsd: number;
}

export interface UsageSummary extends TokenTotals {
	unpricedModels?: string[];
	durationMs: number;
	turnCount: number;
	turnsToGreen: number | null;
}

interface TranscriptUsagePayload {
	input_tokens?: number;
	output_tokens?: number;
	cache_creation_input_tokens?: number;
	cache_read_input_tokens?: number;
	/** Per-TTL cache-write split the API reports alongside the flat total above. */
	cache_creation?: {
		ephemeral_5m_input_tokens?: number;
		ephemeral_1h_input_tokens?: number;
	};
}

interface TranscriptEntry {
	type?: string;
	timestamp?: string;
	message?: {
		id?: string;
		model?: string;
		role?: string;
		content?: unknown;
		usage?: TranscriptUsagePayload;
	};
}

function parseLines(jsonl: string): TranscriptEntry[] {
	const lines = jsonl.split("\n");
	return lines.flatMap((line, index) => {
		if (!line.trim()) return [];
		try {
			return [JSON.parse(line) as TranscriptEntry];
		} catch (error) {
			// A running session's transcript can end mid-write.
			if (index === lines.length - 1) return [];
			throw error;
		}
	});
}

export interface MessageUsage {
	tokens: TokenTotals;
	model: string | null;
	unpriced: boolean;
	timestamp: number | null;
}

export const ZERO_TOTALS: TokenTotals = {
	inputTokens: 0,
	outputTokens: 0,
	cacheCreationInputTokens: 0,
	cacheCreation5mTokens: 0,
	cacheCreation1hTokens: 0,
	cacheReadInputTokens: 0,
	costUsd: 0,
};

function toTokenCounts(u: TranscriptUsagePayload): TokenCounts {
	return {
		inputTokens: u.input_tokens ?? 0,
		outputTokens: u.output_tokens ?? 0,
		cacheCreationInputTokens: u.cache_creation_input_tokens ?? 0,
		// The API reports which TTL each cache-write actually used; only when
		// a turn predates that split being logged do we fall back to this
		// project's 1h-TTL default (see Docs/IMPLEMENTATION_NOTES.md § T-046).
		cacheCreation5mTokens: u.cache_creation?.ephemeral_5m_input_tokens ?? 0,
		cacheCreation1hTokens: u.cache_creation
			? (u.cache_creation.ephemeral_1h_input_tokens ?? 0)
			: (u.cache_creation_input_tokens ?? 0),
		cacheReadInputTokens: u.cache_read_input_tokens ?? 0,
	};
}

/** Claude Code writes one line per content block, each repeating its message's usage, so usage is keyed by message id and counted once. */
function addMessage(
	messages: Map<string, MessageUsage>,
	entry: TranscriptEntry,
): boolean {
	if (entry.type !== "assistant" || !entry.message?.usage) return false;
	const key = entry.message.id ?? `unidentified-${messages.size}`;
	const parsed = Date.parse(entry.timestamp ?? "");
	const counts = toTokenCounts(entry.message.usage);
	const model = entry.message.model ?? null;
	const costUsd = priceMessage(counts, model);
	messages.set(key, {
		tokens: { ...counts, costUsd: costUsd ?? 0 },
		model,
		// Zero-usage entries (e.g. `<synthetic>`) cost nothing whatever they ran on.
		unpriced: costUsd === null && Object.values(counts).some((n) => n > 0),
		timestamp:
			messages.get(key)?.timestamp ?? (Number.isNaN(parsed) ? null : parsed),
	});
	return true;
}

export function unpricedModels(messages: Iterable<MessageUsage>): string[] {
	const names = [...messages]
		.filter((message) => message.unpriced)
		.map((message) => message.model ?? "unknown");
	return [...new Set(names)].sort();
}

/** Adds one transcript's messages to `messages`; pass the same map across transcripts to count a copied message once. */
export function collectMessageUsage(
	jsonl: string,
	messages: Map<string, MessageUsage> = new Map(),
): Map<string, MessageUsage> {
	for (const entry of parseLines(jsonl)) addMessage(messages, entry);
	return messages;
}

/** Pulls the text of a `tool_result` block out of a user-message content array, if present. */
function extractToolResultText(content: unknown[]): string | null {
	for (const block of content) {
		if (
			block &&
			typeof block === "object" &&
			(block as { type?: unknown }).type === "tool_result"
		) {
			const inner = (block as { content?: unknown }).content;
			if (typeof inner === "string") return inner;
			if (Array.isArray(inner)) {
				return inner
					.map((b) =>
						typeof (b as { text?: unknown })?.text === "string"
							? (b as { text: string }).text
							: "",
					)
					.join("\n");
			}
		}
	}
	return null;
}

// scripts/run-tests-quiet.sh (T-048) prints exactly these three lines on a
// fully-passing lint+typecheck+test run, and "FAIL" only on a failing stage —
// this is the signature a tool_result's captured stdout must match to count
// as Step 4 of EXECUTOR_ROUTINE.md going green.
function isPassingTestRunOutput(text: string): boolean {
	return (
		text.includes("lint: pass") &&
		text.includes("typecheck: pass") &&
		text.includes("test: pass") &&
		!text.includes("FAIL")
	);
}

export function addTokenTotals(a: TokenTotals, b: TokenTotals): TokenTotals {
	return {
		inputTokens: a.inputTokens + b.inputTokens,
		outputTokens: a.outputTokens + b.outputTokens,
		cacheCreationInputTokens:
			a.cacheCreationInputTokens + b.cacheCreationInputTokens,
		cacheCreation5mTokens: a.cacheCreation5mTokens + b.cacheCreation5mTokens,
		cacheCreation1hTokens: a.cacheCreation1hTokens + b.cacheCreation1hTokens,
		cacheReadInputTokens: a.cacheReadInputTokens + b.cacheReadInputTokens,
		costUsd: a.costUsd + b.costUsd,
	};
}

/** Sums token usage, duration, turn count, and turns-to-green out of one transcript's raw JSONL content. */
export function summarizeUsage(jsonl: string): UsageSummary {
	const entries = parseLines(jsonl);

	const messages = new Map<string, MessageUsage>();
	let turnsToGreen: number | null = null;
	let firstTimestamp: number | null = null;
	let lastTimestamp: number | null = null;

	for (const entry of entries) {
		if (entry.timestamp) {
			const t = Date.parse(entry.timestamp);
			if (!Number.isNaN(t)) {
				if (firstTimestamp === null) firstTimestamp = t;
				lastTimestamp = t;
			}
		}

		if (addMessage(messages, entry)) continue;

		if (entry.type === "user" && entry.message?.role === "user") {
			const content = entry.message.content;
			if (Array.isArray(content)) {
				const toolResultText = extractToolResultText(content);
				if (
					toolResultText !== null &&
					turnsToGreen === null &&
					isPassingTestRunOutput(toolResultText)
				) {
					turnsToGreen = messages.size;
				}
			}
		}
	}

	const durationMs =
		firstTimestamp !== null && lastTimestamp !== null
			? lastTimestamp - firstTimestamp
			: 0;

	const totals = [...messages.values()].reduce(
		(acc, message) => addTokenTotals(acc, message.tokens),
		ZERO_TOTALS,
	);
	return {
		...totals,
		durationMs,
		turnCount: messages.size,
		turnsToGreen,
		unpricedModels: unpricedModels(messages.values()),
	};
}

/** Resolves the ticket id a session actively worked, from the `tmp/.active-ticket` marker's contents — trimmed, or null if absent/empty. */
export function resolveTicketId(
	activeTicketMarker: string | null,
): string | null {
	const trimmed = activeTicketMarker?.trim();
	return trimmed ? trimmed : null;
}

/** Null means "don't write an artifact" — only sessions actively working a ticket (a non-null ticketId) get tracked; see Docs/IMPLEMENTATION_NOTES.md § T-046/G-011. */
export function resolveArtifactPath(ticketId: string | null): string | null {
	if (ticketId === null) {
		return null;
	}
	return `Docs/tickets/cost-reports/${ticketId}.usage.json`;
}
