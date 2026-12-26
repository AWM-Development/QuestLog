// Layout: constants → exported types → exported logic → private CLI wiring →
// CLI entry. parseContextFiles/runScopeGuard are exported for
// scope-guard.test.ts (Shape 1, .claude/rules/scripts.md); findTicketFile is
// also exported for reuse by any future guard needing "which changed file
// is this PR's own ticket file" (same done/-then-in-progress/ precedence,
// .claude/rules/scripts.md's "Don't duplicate helpers across scripts").
import {
	type ChangedFile,
	gitChangedFiles,
	gitMergeBase,
	isEntryPoint,
	readFileAtRef,
	readFilesAtRef,
	readRepoFile,
	resolveRepoRoot,
} from "./guard-utils.js";
import { planPath, ticketConfigAt } from "./issues.js";
import { inScope, parseFilesInScope } from "./plan-scope.js";

const TICKET_FILE_RE = /^Docs\/tickets\/(in-progress|done)\/(T-\d+)-.*\.md$/;
const CONTEXT_FILES_HEADER_RE = /^Context files/;
const CONTEXT_FILES_ITEM_RE = /^\s+-\s*(\S+)/;

/** Parses the `Context files (load ONLY these):` block into its bare paths — dropping any trailing `§`/parenthetical explanation, per TICKET_SPEC.md's field format. */
export function parseContextFiles(content: string): string[] {
	const lines = content.split("\n");
	const headerIdx = lines.findIndex((line) =>
		CONTEXT_FILES_HEADER_RE.test(line),
	);
	if (headerIdx === -1) return [];

	const paths: string[] = [];
	for (let i = headerIdx + 1; i < lines.length; i++) {
		const line = lines[i];
		if (line === undefined || line.trim() === "") break;
		const match = line.match(CONTEXT_FILES_ITEM_RE);
		if (match?.[1]) paths.push(match[1]);
	}
	return paths;
}

export interface ScopeGuardDeps {
	/** The PR's head branch name — ticket-implementation PRs use `feat/*` (TICKET_SPEC.md's "Branch naming" convention, same signal `/lineup` relies on). */
	headBranch: string;
	/** The PR's base branch name (e.g. "develop"), not a ref — CRITICAL BRANCH RULES requires this to always be `develop`. */
	baseBranchName: string;
	changedFiles: () => ChangedFile[];
	/** Current (post-diff) content of a file, or null if it doesn't exist / wasn't read. */
	readFile: (path: string) => string | null;
	/** The file as it was at the merge base, or null if it didn't exist. */
	readBaseFile: (path: string) => string | null;
	/** Like changedFiles, with a rename as delete + add, so the old path is judged too. */
	allChanges: () => ChangedFile[];
	/** Every file under Docs/tickets/ on the base branch, path to content. */
	baseTickets: () => Map<string, string>;
	/** Where the base branch reads tickets from; files when not given. */
	ticketSource?: () => "files" | "issues";
}

export interface ScopeGuardResult {
	ok: boolean;
	failures: string[];
	warnings: string[];
}

export function findTicketFile(changed: ChangedFile[]): ChangedFile | null {
	const matches = changed.filter((f) => TICKET_FILE_RE.test(f.path));
	// A shipped ticket's diff against develop shows it only under done/ (added) —
	// in-progress/ never appears in a normal wrap-up diff since develop's tree
	// never had it there either. The in-progress/ case is kept as a fallback for
	// a PR opened before the ticket reached done/, an edge case EXECUTOR_ROUTINE.md
	// doesn't otherwise produce but this guard shouldn't silently mishandle.
	return (
		matches.find((f) => f.path.startsWith("Docs/tickets/done/")) ??
		matches.find((f) => f.path.startsWith("Docs/tickets/in-progress/")) ??
		null
	);
}

// Always touched, never declared in Context files: — noise, not signal.
// Full rationale + cross-check against EXECUTOR_ROUTINE.md's wrap-up list:
// Docs/IMPLEMENTATION_NOTES.md § T-111.
const STANDARD_WRAPUP_FILES = new Set([
	"CHANGELOG.md",
	"Docs/IMPLEMENTATION_NOTES.md",
]);
const MILESTONE_DOC_RE = /^Docs\/milestones\/.*\.md$/;
const FRAGMENT_RE =
	/^Docs\/(changelog|implementation-notes)\.d\/(?!README\.md$)[^/]+\.md$/;

function isStandardWrapupFile(path: string): boolean {
	return (
		STANDARD_WRAPUP_FILES.has(path) ||
		MILESTONE_DOC_RE.test(path) ||
		FRAGMENT_RE.test(path)
	);
}

export const BRANCH_TICKET_RE = /(?:^|\/)t-(\d+[a-z]?)(?=-|$)/i;
// A part of the branch name that starts like a ticket number.
const NEAR_TICKET_RE = /(?:^|\/)t[-_]?\d{2,}/i;
const TYPED_BRANCH_RE = /^(feat|chore|fix)\//;
const REMEDY = "Stop and tell the orchestrator, or widen the plan on develop.";
const GATE_STUB_RE = /^Docs\/tickets\/gated\/G-\d+[^/]*\.md$/;
const TICK_RE = /^(\s*- )\[[ xX]\]/gm;

interface Plan {
	id: string;
	path: string;
	files: string[];
	/** Why the list couldn't be read. */
	error?: string;
}

/** With tickets on GitHub, the committed plan is the only one, and it must exist. */
function committedPlan(deps: ScopeGuardDeps, id: string): Plan {
	const path = planPath(id);
	const unusable = (error: string) => ({ id, path, files: [], error });
	const content = deps.baseTickets().get(path);
	if (content === undefined) return unusable("not on the base branch.");
	try {
		const files = parseFilesInScope(content);
		return files === null
			? unusable("no ## Plan section.")
			: { id, path, files };
	} catch (error) {
		return unusable((error as Error).message);
	}
}

// Read from the base branch, so a PR can't widen its own scope.
function findPlan(deps: ScopeGuardDeps): Plan | null {
	const number = deps.headBranch.match(BRANCH_TICKET_RE)?.[1];
	if (!number) return null;
	const id = `T-${number}`;
	if (deps.ticketSource?.() === "issues") return committedPlan(deps, id);
	const ticketRe = new RegExp(
		`^Docs/tickets/(?!reports/)(.+/)?${id}-[^/]*\\.md$`,
	);
	const plans = [...deps.baseTickets()].flatMap(([path, content]) => {
		if (!ticketRe.test(path)) return [];
		const own = content.split("\n").includes(`Branch: ${deps.headBranch}`);
		try {
			const files = parseFilesInScope(content);
			return files === null ? [] : [{ id, path, files, own }];
		} catch (error) {
			return [{ id, path, files: [], own, error: (error as Error).message }];
		}
	});
	return plans.find((p) => p.own) ?? plans[0] ?? null;
}

const noTicketWarning = (branch: string) =>
	`Branch "${branch}" names no ticket, so no plan was checked. A ticket's branch is feat/<milestone>/t-###-<slug>.`;

// GitHub's escaping for a workflow command's message: a branch name is the PR author's.
const escapeCommandData = (text: string) =>
	text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");

const unticked = (content: string) => content.replace(TICK_RE, "$1[ ]");

function outOfScope(deps: ScopeGuardDeps, plan: Plan): string[] {
	const ownFiles = new RegExp(
		`^Docs/((tickets/(.+/)?${plan.id}-[^/]*|(changelog|implementation-notes)\\.d/${plan.id})\\.md|tickets/cost-reports/${plan.id}\\.usage\\.json)$`,
	);
	const changes = deps.allChanges();
	const changed = changes.map((f) => f.path);
	// A gate found mid-ticket is filed on the ticket's branch (GATE_SPEC.md).
	const newGates = new Set(
		changes
			.filter((f) => f.status === "added" && GATE_STUB_RE.test(f.path))
			.map((f) => f.path),
	);
	const packageInScope =
		plan.files.some((f) => /(^|\/)package\.json$/.test(f)) ||
		changed.some(
			(p) => /(^|\/)package\.json$/.test(p) && inScope(p, plan.files),
		);
	const isTickOnly = (path: string) => {
		const before = deps.readBaseFile(path);
		const after = deps.readFile(path);
		return (
			before !== null && after !== null && unticked(before) === unticked(after)
		);
	};
	return changed.filter(
		(path) =>
			!inScope(path, plan.files) &&
			!ownFiles.test(path) &&
			!newGates.has(path) &&
			!(path === "pnpm-lock.yaml" && packageInScope) &&
			!(MILESTONE_DOC_RE.test(path) && isTickOnly(path)),
	);
}

/** The CI job's real entry function — everything `main()` does besides argv/exit wiring. Called directly by tests with synthetic-diff deps, and by `main()` with real git deps. */
export function runScopeGuard(deps: ScopeGuardDeps): ScopeGuardResult {
	const failures: string[] = [];
	const warnings: string[] = [];

	// Otherwise a mistyped number would leave the branch without its plan.
	if (
		TYPED_BRANCH_RE.test(deps.headBranch) &&
		NEAR_TICKET_RE.test(deps.headBranch) &&
		!BRANCH_TICKET_RE.test(deps.headBranch)
	) {
		failures.push(
			`Branch "${deps.headBranch}" looks like it names a ticket. Rename it to <type>/<milestone>/t-###-<slug>.`,
		);
		return { ok: false, failures, warnings };
	}

	// Not a ticket-implementation PR (a planning/gate PR) — none of this job's
	// checks apply. Scope: "for a PR whose diff touches a ticket file... —
	// distinguish by branch name prefix feat/*".
	// A plan binds whatever kind of branch carries its ticket's number.
	const isFeature = deps.headBranch.startsWith("feat/");
	const plan = findPlan(deps);
	if (isFeature && !BRANCH_TICKET_RE.test(deps.headBranch)) {
		warnings.push(noTicketWarning(deps.headBranch));
	}
	if (!isFeature && plan === null) {
		return { ok: true, failures, warnings };
	}

	const changed = deps.changedFiles();

	if (isFeature) {
		if (deps.baseBranchName !== "develop") {
			failures.push(
				`PR base branch is "${deps.baseBranchName}", not "develop" — CRITICAL BRANCH RULES requires ticket branches to PR into develop`,
			);
		}
		for (const file of changed) {
			if (file.path.startsWith("Docs/mockups/")) {
				failures.push(
					`diff touches ${file.path} — Docs/mockups/ is read-only to agents`,
				);
			}
		}
	}

	if (plan !== null) {
		if (plan.error) {
			failures.push(`${plan.path}: ${plan.error} ${REMEDY}`);
		} else if (plan.files.length === 0) {
			failures.push(
				`${plan.path} has a ## Plan that lists no paths in scope. ${REMEDY}`,
			);
		} else {
			for (const path of outOfScope(deps, plan)) {
				failures.push(
					`${path} is outside the Files in scope of ${plan.path} on the base branch. ${REMEDY}`,
				);
			}
		}
	}

	const ticketFile = plan === null ? findTicketFile(changed) : null;
	if (ticketFile !== null) {
		const content = deps.readFile(ticketFile.path);
		const contextFiles = new Set(
			content !== null ? parseContextFiles(content) : [],
		);
		const addedFiles = new Set(
			changed.filter((f) => f.status === "added").map((f) => f.path),
		);

		for (const file of changed) {
			if (file.path === ticketFile.path) continue;
			if (file.path.startsWith("Docs/mockups/")) continue; // already a hard failure above
			if (addedFiles.has(file.path)) continue;
			if (contextFiles.has(file.path)) continue;
			if (isStandardWrapupFile(file.path)) continue;
			warnings.push(
				`${file.path} is outside ${ticketFile.path}'s declared Context files: and wasn't newly created by this diff`,
			);
		}
	}

	return { ok: failures.length === 0, failures, warnings };
}

function realDeps(
	baseRef: string,
	headBranch: string,
	baseBranchName: string,
): ScopeGuardDeps {
	const repoRoot = resolveRepoRoot();
	return {
		headBranch,
		baseBranchName,
		changedFiles: () => gitChangedFiles(repoRoot, baseRef),
		readFile: (path) => readRepoFile(repoRoot, path),
		readBaseFile: (path) =>
			readFileAtRef(repoRoot, gitMergeBase(repoRoot, baseRef), path),
		allChanges: () => gitChangedFiles(repoRoot, baseRef, { noRenames: true }),
		baseTickets: () =>
			readFilesAtRef(repoRoot, baseRef, (path) =>
				path.startsWith("Docs/tickets/"),
			),
		ticketSource: () => ticketConfigAt(repoRoot, baseRef).ticketSource,
	};
}

function printResult(result: ScopeGuardResult, headBranch: string): void {
	const annotated =
		process.env.GITHUB_ACTIONS === "true" ? noTicketWarning(headBranch) : null;
	for (const warning of result.warnings) {
		if (warning === annotated) {
			console.log(`::warning::${escapeCommandData(warning)}`);
		} else {
			console.warn(`⚠️  ${warning}`);
		}
	}
	for (const failure of result.failures) {
		console.error(`❌ ${failure}`);
	}
	if (result.ok) {
		console.log("✅ Scope guard passed.");
	}
}

if (isEntryPoint(import.meta.url)) {
	const baseRef = process.argv[2] ?? "origin/develop";
	const headBranch = process.argv[3] ?? "";
	const baseBranchName = process.argv[4] ?? "develop";
	const result = runScopeGuard(realDeps(baseRef, headBranch, baseBranchName));
	printResult(result, headBranch);
	process.exit(result.ok ? 0 : 1);
}
