import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { COMMAND_TIMEOUT_MS } from "../../core/src/usage-capture/shift-record.js";

// Not generalized into scripts/*.sh — bash solves this cwd problem
// differently already. Full rationale: Docs/IMPLEMENTATION_NOTES.md § T-111.

// pnpm --filter shifts cwd off the repo root; every guard resolves paths
// against this instead. Full rationale: Docs/IMPLEMENTATION_NOTES.md:1010.
// GUARD_REPO_ROOT names the repo to judge when the guard code is another copy.
export function resolveRepoRoot(): string {
	return execFileSync("git", ["rev-parse", "--show-toplevel"], {
		cwd: process.env.GUARD_REPO_ROOT || undefined,
		encoding: "utf-8",
	}).trim();
}

/** Whether this module is the script node was asked to run, by whatever path. */
export function isEntryPoint(moduleUrl: string): boolean {
	const entry = process.argv[1];
	if (!entry) return false;
	return realpathSync(entry) === realpathSync(fileURLToPath(moduleUrl));
}

/**
 * A repo-relative file's committed (post-diff) content, or null if it isn't a
 * file in HEAD. Read from the object store, not the working tree, because
 * .gitattributes can convert a file on checkout.
 */
export function readRepoFile(repoRoot: string, path: string): string | null {
	const output = execFileSync(
		"git",
		["cat-file", "--batch", "--follow-symlinks"],
		{ cwd: repoRoot, input: `HEAD:${path}\n`, maxBuffer: 64 * 1024 * 1024 },
	);
	const start = output.indexOf("\n") + 1;
	const size = output
		.subarray(0, start)
		.toString()
		.match(/^[0-9a-f]+ blob (\d+)\n$/)?.[1];
	return size === undefined
		? null
		: output.subarray(start, start + Number(size)).toString("utf-8");
}

// .gitmodules can otherwise drop a submodule change from a diff.
const DIFF_ALL = "--ignore-submodules=none";

/** Symlinks and submodules the diff adds or changes. */
export function gitLinkedPaths(repoRoot: string, baseRef: string): string[] {
	const fields = execFileSync(
		"git",
		["diff", "--raw", "-z", "--no-renames", DIFF_ALL, `${baseRef}...HEAD`],
		{ encoding: "utf-8", cwd: repoRoot },
	).split("\0");
	const paths: string[] = [];
	// Pairs of ":oldmode newmode oldsha newsha status" and path.
	for (let i = 0; i + 1 < fields.length; i += 2) {
		const mode = fields[i]?.split(" ")[1];
		if (mode === "120000" || mode === "160000") {
			paths.push(fields[i + 1] as string);
		}
	}
	return paths;
}

export type ChangeStatus = "added" | "modified" | "deleted" | "renamed";

export interface ChangedFile {
	path: string;
	status: ChangeStatus;
}

/** Parses `git diff --name-status <baseRef>...HEAD` into {path, status}[]. `noRenames` reports a move as a delete plus an add, for guards that must see the old path. Shared by every guard job whose check operates over a file-level diff (scope-guard.ts, report-guard.ts) — previously reimplemented near-identically in each. */
export function gitChangedFiles(
	repoRoot: string,
	baseRef: string,
	{ noRenames = false } = {},
): ChangedFile[] {
	const output = execFileSync(
		"git",
		[
			// Otherwise non-ASCII paths come back quoted and match no prefix.
			"-c",
			"core.quotePath=false",
			"diff",
			"--name-status",
			DIFF_ALL,
			...(noRenames ? ["--no-renames"] : []),
			`${baseRef}...HEAD`,
		],
		{ encoding: "utf-8", cwd: repoRoot },
	);
	const statusMap: Record<string, ChangeStatus> = {
		A: "added",
		M: "modified",
		D: "deleted",
		R: "renamed",
	};
	return output
		.split("\n")
		.filter((line) => line.length > 0)
		.map((line) => {
			const [rawStatus, ...pathParts] = line.split("\t");
			// A rename line is "R100\told\tnew" — the new path is what matters here.
			const path = pathParts[pathParts.length - 1] ?? "";
			const status = statusMap[(rawStatus ?? "").charAt(0)] ?? "modified";
			return { path, status };
		})
		.filter((f) => f.path.length > 0);
}

/** A file's content at a git ref, or null if it didn't exist there. */
export function readFileAtRef(
	repoRoot: string,
	ref: string,
	path: string,
	timeoutMs = COMMAND_TIMEOUT_MS,
): string | null {
	try {
		return execFileSync("git", ["show", `${ref}:${path}`], {
			encoding: "utf-8",
			cwd: repoRoot,
			stdio: ["ignore", "pipe", "ignore"],
			maxBuffer: 64 * 1024 * 1024,
			timeout: timeoutMs,
			killSignal: "SIGKILL",
		});
	} catch (error) {
		// A call that hung says nothing about whether the file is there.
		if ((error as NodeJS.ErrnoException).code === "ETIMEDOUT") throw error;
		return null;
	}
}

/**
 * A ticket's "P0" to "P2": "P1" when its header says nothing, null when what it
 * says can't be read, so no caller takes an odd spelling for the default.
 */
export function ticketPriority(content: string): string | null {
	const header = content.split(/^## (?![ \t]*priority)/im)[0] ?? "";
	const lines = header.match(/^[ \t#>*_|-]*priority\b.*$/gim) ?? [];
	const values = new Set(
		lines.map((line) =>
			line
				.match(
					/^[ \t>*_-]*priority[*_]*[ \t]*:[ \t*_]*(P[0-2])[*_]*\s*(#.*)?$/i,
				)?.[1]
				?.toUpperCase(),
		),
	);
	if (values.size === 0) return "P1";
	const [value] = values;
	return values.size === 1 ? (value ?? null) : null;
}

export function gitMergeBase(repoRoot: string, baseRef: string): string {
	return execFileSync("git", ["merge-base", baseRef, "HEAD"], {
		cwd: repoRoot,
		encoding: "utf-8",
	}).trim();
}

/** The line numbers in HEAD that `git diff <baseRef>...HEAD` adds, by path. */
export function gitAddedLines(
	repoRoot: string,
	baseRef: string,
): Map<string, Set<number>> {
	const output = execFileSync(
		"git",
		[
			"-c",
			"core.quotePath=false",
			"diff",
			"-U0",
			// Every file as text, whatever .gitattributes or the config says.
			"--text",
			"--no-textconv",
			"--no-ext-diff",
			"--src-prefix=a/",
			"--dst-prefix=b/",
			"--find-renames",
			DIFF_ALL,
			`${baseRef}...HEAD`,
		],
		{ cwd: repoRoot, encoding: "utf-8", maxBuffer: 256 * 1024 * 1024 },
	);
	const added = new Map<string, Set<number>>();
	let path = "";
	// An added line can itself start "++ ", so headers count only before a hunk.
	let inHeader = false;
	for (const line of output.split("\n")) {
		if (line.startsWith("diff --git ")) {
			inHeader = true;
		} else if (inHeader && line.startsWith("+++ b/")) {
			// git ends a name that has spaces with a tab.
			path = line.slice("+++ b/".length).replace(/\t$/, "");
		}
		const hunk = line.match(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/);
		if (!hunk) continue;
		inHeader = false;
		const start = Number(hunk[1]);
		const lines = added.get(path) ?? new Set<number>();
		for (let i = 0; i < Number(hunk[2] ?? 1); i++) lines.add(start + i);
		if (lines.size > 0) added.set(path, lines);
	}
	return added;
}

/** The content at `ref` of every regular file `include` accepts, by path. */
export function readFilesAtRef(
	repoRoot: string,
	ref: string,
	include: (path: string) => boolean,
): Map<string, string> {
	const limits = {
		maxBuffer: 512 * 1024 * 1024,
		timeout: COMMAND_TIMEOUT_MS,
		killSignal: "SIGKILL",
	} as const;
	const entries = execFileSync("git", ["ls-tree", "-r", "-z", ref], {
		cwd: repoRoot,
		encoding: "utf-8",
		...limits,
	})
		.split("\0")
		.flatMap((entry) => {
			// "<mode> blob <sha>\t<path>"
			const [, sha, path] =
				entry.match(/^100\d+ blob ([0-9a-f]+)\t([\s\S]+)$/) ?? [];
			return sha && path && include(path) ? [{ sha, path }] : [];
		});
	const output = execFileSync("git", ["cat-file", "--batch"], {
		cwd: repoRoot,
		input: entries.map((e) => `${e.sha}\n`).join(""),
		...limits,
	});
	let at = 0;
	return new Map(
		entries.map(({ path }) => {
			// "<sha> blob <size>\n<content>\n"
			const start = output.indexOf("\n", at) + 1;
			const size = Number(output.subarray(at, start).toString().split(" ")[2]);
			at = start + size + 1;
			return [path, output.subarray(start, start + size).toString("utf-8")];
		}),
	);
}
