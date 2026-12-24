// The check behind ../deny-direct-merge.sh: reads the hook payload on stdin and
// exits 10 to deny. Any other failure is a crash, which the script handles.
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

const bare = (branch) => branch.replace(/^(refs\/)?heads\//, "");

/**
 * Splits shell text into simple commands: their words without quotes, and any
 * heredoc or here-string fed to them. Substitutions inside double quotes become
 * commands of their own. `{ paren }` entries mark where subshells open and close.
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
		if (separator === "(" || separator === ")") {
			commands.push({ paren: separator });
		}
		redirected = false;
	};
	const substitution = (body) => {
		commands.push({ paren: "(" });
		parse(body, commands);
		commands.push({ paren: ")" });
	};
	const substitutions = (quoted) => {
		for (const match of quoted.matchAll(/\$\(|`([^`]*)`/g)) {
			if (match[1] !== undefined) substitution(match[1]);
			else {
				const from = match.index + 2;
				substitution(quoted.slice(from, closing(quoted, from) - 1));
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

/**
 * Whether pushing the current branch would reach develop or main; null when the
 * directory can't be read.
 */
function currentBranchProtected({ dir, branch }) {
	if (branch) return PROTECTED.test(branch);
	if (!dir) return null;
	try {
		if (PROTECTED.test(git(dir, "rev-parse", "--abbrev-ref", "HEAD"))) {
			return true;
		}
	} catch {
		return null;
	}
	try {
		// Follows push.default, for a branch that tracks develop.
		const to = git(dir, "rev-parse", "--abbrev-ref", "@{push}");
		return PROTECTED.test(to.slice(to.indexOf("/") + 1));
	} catch {
		return false;
	}
}

let hint = "";

/** For a push that leaves the branch to git: `upstream` is -u HEAD. */
function deniedImplicit(state, upstream) {
	const protect = currentBranchProtected(state);
	if (protect !== null) return protect;
	if (upstream) return false;
	hint = "Name the branch: git push origin <branch>.";
	return true;
}

function deniedPush(args, state) {
	const positional = [];
	let repoFlag = false;
	let tagsOnly = false;
	let upstream = false;
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (/^--(all|mirror|branches)$/.test(arg)) return true;
		if (arg === "--tags") tagsOnly = true;
		if (/^(-[a-z]*u[a-z]*|--set-upstream)$/.test(arg)) upstream = true;
		if (arg.startsWith("--repo")) repoFlag = true;
		if (/^(-o|--repo|--push-option|--receive-pack|--exec)$/.test(arg)) i++;
		else if (!arg.startsWith("-")) positional.push(arg);
	}
	const refspecs = positional.slice(repoFlag ? 0 : 1);
	if (refspecs.length === 0) return !tagsOnly && deniedImplicit(state, false);
	for (let i = 0; i < refspecs.length; i++) {
		if (refspecs[i] === "tag") {
			i++;
			continue;
		}
		const spec = refspecs[i].replace(/^\+/, "");
		if (spec === ":") return true;
		const colon = spec.lastIndexOf(":");
		const to = bare(spec.slice(colon + 1));
		if (PROTECTED.test(to)) return true;
		// HEAD, or a command substitution (`$` alone when it was unquoted).
		if (colon < 0 && /^(HEAD$|@$|\$(\(|$))/.test(to)) {
			if (deniedImplicit(state, upstream)) return true;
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
	for (let i = 0; i < args.length; i++) {
		if (/^(-R|--repo|--hostname|-s|--source|-b|--branch)$/.test(args[i])) i++;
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

/** A sync with a destination writes to GitHub; without one, only locally. */
function deniedSync(args) {
	if (!ghArgs(args)[2]) return false;
	const at = args.findIndex((a) => /^(-b|--branch)/.test(a));
	if (at < 0) return true;
	const attached = args[at].replace(/^(--branch=?|-b=?)/, "");
	return PROTECTED.test(bare(attached || (args[at + 1] ?? "")));
}

const VARIABLE = /\$(?:\{(\w+)\}|(\w+))/g;

/** The words under each value the command gave the variables they use. */
function expand(words, vars) {
	const used = new Set(
		words.flatMap((w) => [...w.matchAll(VARIABLE)].map((m) => m[1] ?? m[2])),
	);
	let variants = [{}];
	for (const key of used) {
		if (!vars.has(key)) continue;
		variants = variants
			.flatMap((v) => vars.get(key).map((value) => ({ ...v, [key]: value })))
			.slice(0, 64);
	}
	return variants.map((values) =>
		words.map((w) => w.replace(VARIABLE, (all, a, b) => values[a ?? b] ?? all)),
	);
}

/** Records `NAME=value` commands and `for` lists whose values are literal. */
function assign(words, vars) {
	const literal = (values) => values.filter((v) => !/[$`]/.test(v));
	const set = (key, values) => {
		if (values.length > 0) vars.set(key, values);
		else vars.delete(key);
	};
	const rest = words.slice(
		words.findIndex((w) => !/^(then|do|else|\{)$/.test(w)),
	);
	if (rest[0] === "for" && rest[2] === "in") {
		set(rest[1], literal(expand(rest.slice(3), vars).flat()));
		return;
	}
	if (/^(export|declare|local|readonly|typeset)$/.test(rest[0])) rest.shift();
	const pairs = rest.filter((w) => !w.startsWith("-"));
	if (!pairs.every((w) => /^\w+=/.test(w))) return;
	for (const pair of pairs) {
		const at = pair.indexOf("=");
		const values = expand([pair.slice(at + 1)], vars).flat();
		set(pair.slice(0, at), literal(values));
	}
}

function deniedShell(source, cwd, vars = new Map()) {
	const commands = parse(withoutProse(source));
	const state = { dir: cwd, branch: null, vars: new Map(vars) };
	const outer = [];
	for (const [index, command] of commands.entries()) {
		if (command.paren === "(") {
			outer.push({ ...state, vars: new Map(state.vars) });
		} else if (command.paren) {
			const saved = outer.pop();
			if (!saved) continue;
			state.vars = saved.vars;
			// A checkout in the same directory outlasts the subshell.
			if (saved.dir !== state.dir) {
				state.dir = saved.dir;
				state.branch = saved.branch;
			}
		} else {
			const from = commands[index - 1];
			for (const words of expand(command.words, state.vars)) {
				if (deniedCommand(words, command.stdin, from, state)) return true;
			}
			assign(command.words, state.vars);
		}
	}
	return false;
}

function deniedCommand(words, stdin, from, state) {
	if (words[0] === "cd" || words[0] === "pushd") {
		const to = moveTo(state.dir, words[1]);
		if (to !== state.dir) state.branch = null;
		state.dir = to;
		return false;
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
			if (group === "repo" && verb === "sync" && deniedSync(args)) return true;
			if (group === "api" && deniedRequest("gh", args, stdin)) return true;
		} else if (tool === "curl" || tool === "wget") {
			if (deniedRequest(tool, args, stdin)) return true;
		} else if (tool === "eval") {
			if (deniedShell(args.join(" "), state.dir, state.vars)) return true;
		} else if (SHELL.test(tool)) {
			const c = args.findIndex((a) => /^-[a-z]*c$/.test(a));
			const scripts = c >= 0 ? [args[c + 1] ?? ""] : [...stdin];
			// A shell given no script runs what is piped into it.
			if (c < 0 && from?.piped) scripts.push(...from.words, ...from.stdin);
			if (scripts.some((s) => deniedShell(s, state.dir, state.vars))) {
				return true;
			}
		}
	}
	return false;
}

function deniedTool(tool, input) {
	const [, server = "", ...rest] = tool.split("__");
	const verb = rest.join("__");
	const parts = verb
		.replace(/([a-z])([A-Z])/g, "$1_$2")
		.toLowerCase()
		.split("_");
	const has = (...words) => words.some((w) => parts.includes(w));
	if (has("get", "list", "search", "read")) return false;
	const query = String(input.query ?? input.mutation ?? "");
	if (/\bmutation\b/i.test(query) && MUTATION.test(query)) return true;
	if (/merge_?pull_?request|auto_?merge|merge_?branch/i.test(verb)) return true;
	if (/github/i.test(server) && has("merge")) return true;
	const branch = input.branch ?? input.branchName ?? input.branch_name;
	return (
		PROTECTED.test(bare(String(branch ?? ""))) &&
		has("merge", "push", "commit", "file", "files", "contents")
	);
}

const {
	tool_name: tool = "",
	tool_input: input = {},
	cwd = process.cwd(),
} = JSON.parse(require("node:fs").readFileSync(0, "utf8")) ?? {};
let denied = false;
if (typeof input.command === "string") {
	denied = deniedShell(input.command, cwd);
} else if (tool.startsWith("mcp__")) denied = deniedTool(tool, input);
if (denied && hint) console.error(hint);
process.exit(denied ? 10 : 0);
