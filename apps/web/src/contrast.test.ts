// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = [
	"../../../packages/shared/src/styles/design-tokens.css",
	"./index.css",
]
	.map((path) => readFileSync(new URL(path, import.meta.url), "utf8"))
	.join("\n")
	.replace(/\/\*[\s\S]*?\*\//g, "");

/** The body of every block with exactly this selector. */
function blocks(selector: string): string[] {
	const escaped = selector.replace(".", "\\.");
	const matches = css.matchAll(
		new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, "gm"),
	);
	return [...matches].map(([, body = ""]) => body);
}

/** The custom properties those blocks set. */
function tokens(selector: string): Record<string, string> {
	return Object.fromEntries(
		blocks(selector).flatMap((body) =>
			[...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(
				([, name, value]) => [name, value?.trim()],
			),
		),
	);
}

/** WCAG 2.x relative luminance of a `#rrggbb` colour. */
function luminance(hex: string) {
	if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`not #rrggbb: ${hex}`);
	const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
		const channel = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
		return channel <= 0.04045
			? channel / 12.92
			: ((channel + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string) {
	const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [
		number,
		number,
	];
	return (light + 0.05) / (dark + 0.05);
}

const base = tokens(":root");
const themes = [...new Set(css.match(/\.theme-[\w-]+/g))];
const BACKGROUNDS = [
	"--bg-void",
	"--bg-surface",
	"--bg-elevated",
	"--bg-focal",
];

describe("--text-secondary contrast", () => {
	it("finds the campaign themes", () => {
		expect(themes).toEqual(
			expect.arrayContaining([
				".theme-sci-fi",
				".theme-horror",
				".theme-western",
				".theme-modern",
			]),
		);
	});

	// A theme named in a grouped or nested selector is not parsed, and would be
	// checked against the base colours instead of its own.
	it.each(themes)("parses every rule that names %s", (theme) => {
		const named = css.match(new RegExp(`\\${theme}(?![\\w-])`, "g"));
		expect(blocks(theme)).toHaveLength(named?.length ?? 0);
	});

	it.each(
		[":root", ...themes].flatMap((theme) =>
			BACKGROUNDS.map((background) => [theme, background] as const),
		),
	)("is at least 4.5:1 in %s on %s", (theme, background) => {
		const set = { ...base, ...tokens(theme) };
		expect(
			contrastRatio(set["--text-secondary"] ?? "", set[background] ?? ""),
		).toBeGreaterThanOrEqual(4.5);
	});
});
