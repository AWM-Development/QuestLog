// The check behind ../deny-direct-merge.sh: reads the hook payload on stdin and
// exits 1 to deny.
const { execFileSync } = require("node:child_process");
const { resolve } = require("node:path");
const { homedir } = require("node:os");
const { withoutProse } = require("./without-prose.cjs");

const PROTECTED = /^(develop|main)$/;
const MUTATION =
	/\b(mergePullRequest|enablePullRequestAutoMerge|mergeBranch|updateRefs?|deleteRef)\b/i;
const SHELL = /^(bash|sh|zsh|dash)$/;

const name = (word) => word.slice(word.lastIndexOf("/") + 1);

/** The index just past the `)` that closes a `$(` whose body starts at `from`. */
function closing(text, from) {
	let depth = 1;
	let i = from;
	for (; i < text.length && depth > 0; i++) {
		if (text[i] === "(") depth++;
		else if (text[i] === ")") depth--;
	}
	return i;
}

/**
 * Splits shell text into simple commands: their words without quotes, and any
 * heredoc or here-string fed to them. Substitutions inside double quotes become
 * commands of their own.
 */
function parse(text, commands = []) {
	let command = { words: [], stdin: [] };
	let word = null;
	let redirected = false;
	let heredocs = [];
	const add = (chars) => {
		word = (word ?? "") + chars;
	};
	const endWord = () => {
		if (word !== null && !redirected) command.words.push(word);
		if (word !== null) redirected = false;
		word = null;
	};
	const endCommand = (separator) => {
		endWord();
		if (command.words.length > 0) {
			command.piped = separator === "|";
			commands.push(command);
			command = { words: [], stdin: [] };
		}
		redirected = false;
	};
	const substitutions = (quoted) => {
		for (const match of quoted.matchAll(/\$\(|`([^`]*)`/g)) {
			if (match[1] !== undefined) parse(match[1], commands);
			else {
				const from = match.index + 2;
				parse(quoted.slice(from, closing(quoted, from) - 1), commands);
			}
		}
	};

	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (c === "\\") {
			if (text[i + 1] !== "\n") add(text[i + 1] ?? "");
			i++;
		} else if (c === "'" || c === '"') {
			let end = i + 1;
			while (end < text.length && text[end] !== c) {
				end += c === '"' && text[end] === "\\" ? 2 : 1;
			}
			// Unclosed: read on, rather than swallow the rest.
			if (end >= text.length) continue;
			let quoted = text.slice(i + 1, end);
			if (c === '"') {
				substitutions(quoted.replace(/\\[\\`$]/g, ""));
				quoted = quoted.replace(/\\\n/g, "").replace(/\\(["\\`$])/g, "$1");
			}
			add(quoted);
			i = end;
		} else if (c === "#" && word === null) {
			while (i + 1 < text.length && text[i + 1] !== "\n") i++;
		} else if (c === " " || c === "\t") {
			endWord();
		} else if (text.startsWith("<<<", i)) {
			endWord();
			const [all, , , quoted, bare] =
				/^<<<[ \t]*((['"])([\s\S]*?)\2|(\S*))/.exec(text.slice(i)) ?? ["<<<"];
			command.stdin.push(quoted ?? bare ?? "");
			i += all.length - 1;
		} else if (text.startsWith("<<", i)) {
			endWord();
			const match = /^<<-?[ \t]*(['"]?)([\w-]+)\1/.exec(text.slice(i));
			if (match) {
				heredocs.push({ delimiter: match[2], command });
				i += match[0].length - 1;
			} else i++;
		} else if (c === ">" || c === "<") {
			if (word !== null && /^\d+$/.test(word)) word = null;
			endWord();
			while (/[>&|]/.test(text[i + 1] ?? "")) i++;
			redirected = true;
		} else if (c === "\n") {
			endCommand(c);
			for (const { delimiter, command: owner } of heredocs) {
				const body = [];
				while (i + 1 < text.length) {
					const end = text.indexOf("\n", i + 1);
					const line = text.slice(i + 1, end < 0 ? text.length : end);
					i += line.length + 1;
					if (line.trim() === delimiter) break;
					body.push(line);
				}
				owner.stdin.push(body.join("\n"));
			}
			heredocs = [];
		} else if (";&|()`".includes(c)) {
			// `||` is not a pipe.
			const or = c === "|" && text[i + 1] === "|";
			if (or) i++;
			endCommand(or ? ";" : c);
		} else add(c);
	}
	endCommand();
	return commands;
}

function git(dir, ...args) {
	return execFileSync("git", ["-C", dir, ...args], {
		encoding: "utf8",
		stdio: ["ignore", "pipe", "ignore"],
	}).trim();
}

/** Drops git's global options, following -C. */
function gitCommand(args, from) {
	let i = 0;
	let dir = from;
	while (args[i]?.startsWith("-")) {
		if (args[i] === "-C") dir = moveTo(dir, args[i + 1]);
		i += /^(-C|-c|--git-dir|--work-tree|--namespace)$/.test(args[i]) ? 2 : 1;
	}
	return { verb: args[i], rest: args.slice(i + 1), dir };
}

/** The directory after `cd`, or null when the text alone doesn't say. */
function moveTo(dir, to = "~") {
	const path = to.replace(/^~(?=\/|$)/, homedir());
	if (/[$*?]/.test(path) || path === "-") return null;
	if (path.startsWith("/")) return path;
	return dir && resolve(dir, path);
}

/** Whether pushing the current branch would reach develop or main. */
function currentBranchProtected({ dir, branch }) {
	if (branch) return PROTECTED.test(branch);
	if (!dir) return true;
	try {
		if (PROTECTED.test(git(dir, "rev-parse", "--abbrev-ref", "HEAD"))) {
			return true;
		}
	} catch {
		return true;
	}
	try {
		// Follows push.default, for a branch that tracks develop.
		const to = git(dir, "rev-parse", "--abbrev-ref", "@{push}");
		return PROTECTED.test(to.slice(to.indexOf("/") + 1));
	} catch {
		return false;
	}
}

function deniedPush(args, state) {
	const positional = [];
	let repoFlag = false;
	let tagsOnly = false;
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (/^--(all|mirror|branches)$/.test(arg)) return true;
		if (arg === "--tags") tagsOnly = true;
		if (arg.startsWith("--repo")) repoFlag = true;
		if (/^(-o|--repo|--push-option|--receive-pack|--exec)$/.test(arg)) i++;
		else if (!arg.startsWith("-")) positional.push(arg);
	}
	const refspecs = positional.slice(repoFlag ? 0 : 1);
	if (refspecs.length === 0) {
		return !tagsOnly && currentBranchProtected(state);
	}
	for (let i = 0; i < refspecs.length; i++) {
		if (refspecs[i] === "tag") {
			i++;
			continue;
		}
		const spec = refspecs[i].replace(/^\+/, "");
		if (spec === ":") return true;
		const colon = spec.lastIndexOf(":");
		const to = spec.slice(colon + 1).replace(/^(refs\/)?heads\//, "");
		if (PROTECTED.test(to)) return true;
		if (colon < 0 && /^(HEAD$|@$|\$)/.test(to)) {
			if (currentBranchProtected(state)) return true;
		} else if (to.includes("*") && !spec.includes("refs/tags/")) return true;
	}
	return false;
}

/** Remembers the branch a checkout or switch leaves a later push on. */
function checkout(args, state) {
	const create = args.findIndex((a) => /^(-[bBcC]|--create|--orphan)$/.test(a));
	if (create >= 0) {
		state.branch = args[create + 1];
		return;
	}
	const to = args.find((a) => !a.startsWith("-"));
	if (!to || args.includes("--")) return;
	try {
		if (!PROTECTED.test(to)) {
			git(state.dir, "rev-parse", "--verify", "-q", `refs/heads/${to}`);
		}
		state.branch = to;
	} catch {}
}

function ghArgs(args) {
	const positional = [];
	for (let i = 0; i < args.length && positional.length < 2; i++) {
		if (/^(-R|--repo|--hostname)$/.test(args[i])) i++;
		else if (!args[i].startsWith("-")) positional.push(args[i]);
	}
	return positional;
}

/** Whether a gh api, curl or wget call writes, going by its flags. */
function writes(tool, args) {
	for (let i = 0; i < args.length; i++) {
		const method = /^(?:-[a-zA-Z]*X|--method|--request)(?:=?(.+))?$/.exec(
			args[i],
		);
		if (method) return !/^(get|head)$/i.test(method[1] ?? args[i + 1] ?? "");
	}
	const body =
		tool === "gh"
			? /^(-[a-zA-Z]*[fF]|--(raw-)?field|--input)/
			: /^(-[a-zA-Z]*[dFT]|--(data|form|json|upload-file|post-))/;
	return args.some((a) => body.test(a));
}

function deniedRequest(tool, args, stdin) {
	const text = [...args, ...stdin].join("\n");
	if (MUTATION.test(text)) return true;
	if (
		/\bcreateCommitOnBranch\b/.test(text) &&
		/\b(develop|main)\b/.test(text)
	) {
		return true;
	}
	if (!writes(tool, args)) return false;
	// gh takes a path; curl's must be GitHub's, not some local route.
	const paths = args
		.filter((a) => tool === "gh" || /repos\//i.test(a))
		.map((a) => a.split(/[?#]/)[0].replace(/\/$/, ""));
	return paths.some((path) => {
		if (/\/pulls\/[^/]+\/merge$|\/merges$/i.test(path)) return true;
		if (/\/git\/refs\/heads\/(develop|main)$/i.test(path)) return true;
		if (/\/git\/refs$/i.test(path)) {
			return /refs\/heads\/(develop|main)\b/.test(text);
		}
		if (!/\/contents\//i.test(path)) return false;
		// With no branch, the contents API commits to the default one.
		const branch = /\bbranch["']?\s*[=:]\s*["']?([^"'\s,}&]+)/.exec(text);
		return !branch || PROTECTED.test(branch[1]);
	});
}

function deniedShell(source, cwd) {
	const commands = parse(withoutProse(source));
	const state = { dir: cwd, branch: null };
	for (const [index, { words, stdin }] of commands.entries()) {
		if (words[0] === "cd" || words[0] === "pushd") {
			state.dir = moveTo(state.dir, words[1]);
			state.branch = null;
			continue;
		}
		for (let i = 0; i < words.length; i++) {
			const tool = name(words[i]);
			const args = words.slice(i + 1);
			if (tool === "git") {
				const { verb, rest, dir } = gitCommand(args, state.dir);
				const at = dir === state.dir ? state : { dir, branch: null };
				if (verb === "push" && deniedPush(rest, at)) return true;
				if (verb === "checkout" || verb === "switch") checkout(rest, at);
			} else if (tool === "gh") {
				const [group, verb] = ghArgs(args);
				if (group === "pr" && verb === "merge") return true;
				if (group === "api" && deniedRequest("gh", args, stdin)) return true;
			} else if (tool === "curl" || tool === "wget") {
				if (deniedRequest(tool, args, stdin)) return true;
			} else if (tool === "eval") {
				if (deniedShell(args.join(" "), state.dir)) return true;
			} else if (SHELL.test(tool)) {
				const c = args.findIndex((a) => /^-[a-z]*c$/.test(a));
				const scripts = c >= 0 ? [args[c + 1] ?? ""] : [...stdin];
				// A shell given no script runs what is piped into it.
				const from = commands[index - 1];
				if (c < 0 && from?.piped) scripts.push(...from.words, ...from.stdin);
				if (scripts.some((s) => deniedShell(s, state.dir))) return true;
			}
		}
	}
	return false;
}

function deniedTool(tool, input, cwd) {
	const [, server = "", ...rest] = tool.split("__");
	const verb = rest.join("__");
	if (/^(get|list|search|read)(_|$)/.test(verb)) return false;
	if (MUTATION.test(String(input.query ?? input.mutation ?? ""))) return true;
	if (/merge_?pull_?request|auto_?merge|merge_?branch/i.test(verb)) return true;
	if (!/github/i.test(server)) return false;
	if (/merge/i.test(verb)) return true;
	return (
		/^(push_files|create_or_update_file|delete_file)$/.test(verb) &&
		PROTECTED.test(input.branch ?? "main")
	);
}

const raw = require("node:fs").readFileSync(0, "utf8");
let denied;
try {
	const {
		tool_name: tool = "",
		tool_input: input = {},
		cwd = process.cwd(),
	} = JSON.parse(raw);
	if (typeof input.command === "string") {
		denied = deniedShell(input.command, cwd);
	} else denied = tool.startsWith("mcp__") && deniedTool(tool, input, cwd);
} catch {
	// Not a payload this reads: deny only what plainly merges.
	denied =
		/gh pr merge|mergePullRequest|git push[^\n"]*\b(main|develop)\b/.test(raw);
}
process.exit(denied ? 1 : 0);
