import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { QUESTLOG_VERSION } from "../version.js";

const STYLES = `
:root { color-scheme: light; --bg: #ffffff; --fg: #1c1a17; --muted: #5f5a52; --line: #c9c2b6; }
@media (prefers-color-scheme: dark) {
	:root { color-scheme: dark; --bg: #1c1b19; --fg: #ece8e0; --muted: #b0a99d; --line: #4a453d; }
}
:root[data-theme="light"] { color-scheme: light; --bg: #ffffff; --fg: #1c1a17; --muted: #5f5a52; --line: #c9c2b6; }
:root[data-theme="dark"] { color-scheme: dark; --bg: #1c1b19; --fg: #ece8e0; --muted: #b0a99d; --line: #4a453d; }
body { margin: 0; padding: 16px; background: var(--bg); color: var(--fg); font: 16px/1.45 system-ui, sans-serif; overflow-wrap: break-word; }
h1 { margin: 0; font-size: 1.4rem; }
h2 { margin: 20px 0 8px; font-size: 1.1rem; border-bottom: 1px solid var(--line); }
p { margin: 8px 0; }
hr { border: 0; border-top: 1px solid var(--line); }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 4px; text-align: left; border-bottom: 1px solid var(--line); }
footer { margin-top: 16px; padding-top: 8px; border-top: 2px solid var(--line); color: var(--muted); font-size: 0.875rem; }
`;

// Kept as text: a function's own source differs between tsx and the built server.
const PAGE_SCRIPT = `
const card = document.getElementById("card");
const status = document.getElementById("status");

function line(parent, tag, text) {
	const element = document.createElement(tag);
	element.textContent = text;
	parent.append(element);
}

function plainCard(monster) {
	card.replaceChildren();
	line(card, "h1", monster.name);
	line(card, "p", monster.size + " " + monster.type);
	line(card, "p", "Armour Class " + monster.armorClass);
	line(card, "p", "Hit Points " + monster.hitPoints);
	line(card, "p", "Speed " + monster.speed);
	line(card, "p", monster.text);
}

// Without a theme from the host, the styles follow the system's setting.
function applyTheme(context) {
	if (context?.theme) document.documentElement.dataset.theme = context.theme;
}

const app = new App({ name: "questlog-test-card", version: VERSION });

app.ontoolresult = (result) => {
	const html = result._meta && result._meta.statBlockHtml;
	const monster = result.structuredContent;
	if (html) card.innerHTML = html;
	else if (monster) plainCard(monster);
	else card.textContent = "The result held nothing to draw.";
	status.replaceChildren();
	line(status, "div", "structuredContent: " + (monster ? "arrived" : "missing"));
	line(status, "div", "_meta: " + (html ? "arrived" : "missing"));
};
app.onhostcontextchanged = applyTheme;

app.connect().then(
	() => applyTheme(app.getHostContext()),
	(error) => {
		status.textContent = "Could not connect to the app showing this card: " + error.message;
	},
);
`;

/** The library's one-file build, with its final export turned into a local `App`. */
function inlinedLibrary(): string {
	const path = createRequire(import.meta.url).resolve(
		"@modelcontextprotocol/ext-apps/app-with-deps",
	);
	const source = readFileSync(path, "utf-8");
	const exports = source.match(/export\s*\{([^{}]*)\};?\s*$/);
	const local = exports?.[1]?.match(/(?:^|,)\s*([\w$]+) as App\s*(?:,|$)/)?.[1];
	if (!exports || !local) {
		throw new Error(`Test card: no "App" export found at the end of ${path}`);
	}
	// A function scope, so the library's short names can't clash with the page's.
	return `const App = (() => {\n${source.slice(0, exports.index)}\nreturn ${local};\n})();`;
}

/** The whole test card page: nothing in it is loaded from another address. */
export function buildTestCardPage(): string {
	const script = [
		inlinedLibrary(),
		`const VERSION = ${JSON.stringify(QUESTLOG_VERSION)};`,
		PAGE_SCRIPT,
	]
		.join("\n")
		.replace(/<\/script/gi, "<\\/script");
	const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>QuestLog test card</title>
<style>${STYLES}</style>
</head>
<body>
<main id="card"></main>
<footer id="status">No tool result has arrived yet.</footer>
<script type="module">__SCRIPT__</script>
</body>
</html>
`;
	// A function, because the library's text holds "$&" and the like.
	return page.replace("__SCRIPT__", () => script);
}
