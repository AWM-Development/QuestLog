import {
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { UsageArtifact } from "./artifact.js";
import {
	type RunCaptureResult,
	type RunnerCostAdapter,
	buildUsageArtifactFromRunCaptureResult,
} from "./runner-adapter.js";
import { findShiftFile, readShiftFile } from "./shift-file.js";
import {
	type TokenTotals,
	type UsageSummary,
	addTokenTotals,
	resolveArtifactPath,
	resolveTicketId,
	summarizeUsage,
} from "./usage-summary.js";

export interface HookPayload {
	transcript_path: string;
	session_id: string;
}

export interface CaptureUsageDeps {
	/** Resolves the ticket id this run processed, or null (no active ticket — nothing gets written). Injected so tests never shell out to git. */
	resolveTicketId: () => string | null;
}

const ZERO_TOTALS: TokenTotals = {
	inputTokens: 0,
	outputTokens: 0,
	cacheCreationInputTokens: 0,
	cacheCreation5mTokens: 0,
	cacheCreation1hTokens: 0,
	cacheReadInputTokens: 0,
	costUsd: 0,
};

/** Claude Code writes subagent transcripts to `<session id>/subagents/` beside the main one; the flat `subagents/` sibling is the older layout. */
export function listSubagentTranscripts(transcriptPath: string): string[] {
	return [
		join(transcriptPath.replace(/\.jsonl$/, ""), "subagents"),
		join(dirname(transcriptPath), "subagents"),
	].flatMap((dir) =>
		existsSync(dir)
			? readdirSync(dir, { recursive: true, encoding: "utf-8" })
					.filter((f) => f.endsWith(".jsonl"))
					.map((f) => join(dir, f))
			: [],
	);
}

/** Every transcript belonging to one session, main one first. Subagents are gathered from all project directories. Throws when the main transcript is missing. */
export function listSessionTranscripts(
	claudeHomeDir: string,
	sessionId: string,
): string[] {
	const main = resolveHookPayloadFromEnv(claudeHomeDir, sessionId);
	if (main === null) {
		throw new Error(`no transcript for session ${sessionId}`);
	}
	const projectsDir = join(claudeHomeDir, ".claude", "projects");
	const subagents = readdirSync(projectsDir).flatMap((project) =>
		listSubagentTranscripts(join(projectsDir, project, `${sessionId}.jsonl`)),
	);
	return [...new Set([main.transcript_path, ...subagents])];
}

function summarizeFile(path: string): UsageSummary {
	const summary = summarizeUsage(readFileSync(path, "utf-8"));
	if (summary.unpricedModels?.length) {
		console.error(
			`capture-usage: no price for ${summary.unpricedModels.join(", ")} in ${path}; the artifact's cost leaves it out`,
		);
	}
	return summary;
}

function readSubagentTotals(transcriptPath: string): TokenTotals | null {
	const files = listSubagentTranscripts(transcriptPath);
	if (files.length === 0) return null;

	return files.reduce<TokenTotals>(
		(acc, file) => addTokenTotals(acc, summarizeFile(file)),
		ZERO_TOTALS,
	);
}

/** Capture must still write its artifact when the shift file is unreadable; the budget guard is what stops on that. */
function currentShiftId(
	projectDir: string,
	sessionId: string,
): string | undefined {
	try {
		const path = findShiftFile(projectDir);
		const shift = path === null ? null : readShiftFile(path);
		return shift?.sessionId === sessionId ? shift.shiftId : undefined;
	} catch (error) {
		console.error(`capture-usage: ${(error as Error).message}`);
		return undefined;
	}
}

/** The `claude-code` implementation of `RunnerCostAdapter` (T-109 / `G-020` § Notes 3) — reads the main transcript plus its subagent transcripts and reports the full token/cache breakdown. `captureRun`'s `projectDir` parameter is part of the interface's shape but unused here: the transcript path is already known from `payload`, unlike a runner that would need it to locate its own local logs. */
export function createClaudeCodeRunnerCostAdapter(
	payload: HookPayload,
	deps: CaptureUsageDeps,
): RunnerCostAdapter {
	return {
		resolveTicketId: deps.resolveTicketId,
		captureRun(): RunCaptureResult {
			const mainSummary = summarizeFile(payload.transcript_path);
			const reviewerSubagentTotals = readSubagentTotals(
				payload.transcript_path,
			);

			return {
				runner: "claude-code",
				ticketId: deps.resolveTicketId(),
				sessionId: payload.session_id,
				durationMs: mainSummary.durationMs,
				turnCount: mainSummary.turnCount,
				turnsToGreen: mainSummary.turnsToGreen,
				humanMessageCount: null,
				tokenTotals: mainSummary,
				reviewerSubagentTokenTotals: reviewerSubagentTotals,
				vendorCost: null,
			};
		},
	};
}

/** Thin wrapper: delegates all computation to the `claude-code` `RunnerCostAdapter` and writes the artifact file. No active ticket means no artifact — skips reading the transcript entirely rather than writing a session it's not tracking (checked via `resolveTicketId()` before `captureRun()` is ever called). */
export function captureUsage(
	payload: HookPayload,
	projectDir: string,
	deps: CaptureUsageDeps,
): { artifactPath: string | null; artifact: UsageArtifact | null } {
	const adapter = createClaudeCodeRunnerCostAdapter(payload, deps);
	const ticketId = adapter.resolveTicketId();
	const relativePath = resolveArtifactPath(ticketId);
	if (relativePath === null) {
		return { artifactPath: null, artifact: null };
	}

	const result = adapter.captureRun(projectDir);
	const artifact = buildUsageArtifactFromRunCaptureResult(result);
	artifact.shift_id = currentShiftId(projectDir, payload.session_id);

	const artifactPath = join(projectDir, relativePath);
	mkdirSync(dirname(artifactPath), { recursive: true });
	writeFileSync(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`);

	return { artifactPath, artifact };
}

/** Real (impure) ticket-id resolution: reads the explicit `tmp/.active-ticket` marker a session writes when it picks up ticket work (EXECUTOR_ROUTINE.md Step 2). No marker means no active ticket work — never a guess. Lives under `tmp/`, not `.claude/` — see T-062. */
export function resolveActiveTicketId(projectDir: string): string | null {
	const markerPath = join(projectDir, "tmp", ".active-ticket");
	if (!existsSync(markerPath)) return null;
	return resolveTicketId(readFileSync(markerPath, "utf-8"));
}

/** Derives {transcript_path, session_id} from CLAUDE_CODE_SESSION_ID + the CLI's transcript layout under ~/.claude/projects. Used whenever stdin carries no JSON payload — the only invocation path since T-069 removed the session-start.sh stash file. See Docs/IMPLEMENTATION_NOTES.md § T-069. */
export function resolveHookPayloadFromEnv(
	claudeHomeDir: string,
	sessionId: string | undefined,
): HookPayload | null {
	if (!sessionId) return null;

	const projectsDir = join(claudeHomeDir, ".claude", "projects");
	if (!existsSync(projectsDir)) return null;

	for (const projectName of readdirSync(projectsDir)) {
		const candidate = join(projectsDir, projectName, `${sessionId}.jsonl`);
		if (existsSync(candidate)) {
			return { transcript_path: candidate, session_id: sessionId };
		}
	}
	return null;
}

// Entry point: reads the Stop hook's stdin JSON payload and writes the usage artifact, falling back to resolveHookPayloadFromEnv (see its doc comment) when stdin is empty.
if (import.meta.url === `file://${process.argv[1]}`) {
	const projectDir = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
	let stdin = "";
	try {
		stdin = readFileSync(0, "utf-8");
	} catch {
		stdin = "";
	}

	const payload: HookPayload | null = stdin.trim()
		? (JSON.parse(stdin) as HookPayload)
		: resolveHookPayloadFromEnv(homedir(), process.env.CLAUDE_CODE_SESSION_ID);

	if (payload === null) {
		console.error(
			"capture-usage: no stdin payload and no session found via CLAUDE_CODE_SESSION_ID — skipping usage capture",
		);
		process.exit(0);
	}

	captureUsage(payload, projectDir, {
		resolveTicketId: () => resolveActiveTicketId(projectDir),
	});
}
