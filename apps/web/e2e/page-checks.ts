// What every page's UI test shares: the network guard, sign-in, a screenshot and
// the accessibility check.
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { type Page, expect, test } from "@playwright/test";
import { apiUrl } from "./seed.js";

export type Finding = { rule: string; target: string; html: string };

export const WIDTHS = [375, 768, 1280];
export const WEB_ROOT = fileURLToPath(new URL("..", import.meta.url));
// index.html links Google Fonts. Answered here, so nothing is sent; screenshots
// use the fallback fonts.
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];

/** Call once in a test file: fails any test that sends a request off localhost. */
export function guardNetwork() {
	let outsideRequests: string[];

	test.beforeEach(async ({ context }) => {
		outsideRequests = [];
		await context.route("**/*", (route) => {
			const { hostname, href } = new URL(route.request().url());
			if (hostname === "localhost") return route.continue();
			if (FONT_HOSTS.includes(hostname)) {
				return route.fulfill({ contentType: "text/css", body: "" });
			}
			outsideRequests.push(href);
			return route.abort();
		});
	});

	test.afterEach(() => {
		expect(outsideRequests, "requests leaving localhost").toEqual([]);
	});
}

/** Stands in for website sign-in (T-223): the token is added in the browser, to API calls only. */
export async function signIn(page: Page, accessToken: string) {
	await page.route(`${apiUrl}/trpc/**`, (route) =>
		route.fallback({
			headers: {
				...route.request().headers(),
				authorization: `Bearer ${accessToken}`,
			},
		}),
	);
}

export async function screenshotWholePage(page: Page, name: string) {
	const { width } = page.viewportSize() ?? { width: 1280 };
	// The page scrolls inside <main>, so grow the window to show all of it.
	const contentHeight = await page
		.locator("main")
		.evaluate((main) => main.scrollHeight);
	await page.setViewportSize({ width, height: Math.max(900, contentHeight) });
	await page.screenshot({
		path: join(WEB_ROOT, `screenshots/${name}-${width}.png`),
		animations: "disabled",
	});
}

function sameFinding(a: Finding, b: Finding) {
	return a.rule === b.rule && a.target === b.target && a.html === b.html;
}

/**
 * `known` lists the serious and critical axe findings accepted on the page, the
 * same at all three widths. A finding is known only when all three fields match;
 * any other fails, and so does an entry that matches nothing.
 */
export async function checkAccessibility(page: Page, known: Finding[]) {
	const { violations } = await new AxeBuilder({ page }).analyze();
	const found = violations
		.filter((v) => v.impact === "serious" || v.impact === "critical")
		.flatMap((v) =>
			v.nodes.map((node) => ({
				rule: v.id,
				target: node.target.join(" "),
				html: node.html,
			})),
		);
	expect(
		found.filter(
			(finding) => !known.some((entry) => sameFinding(entry, finding)),
		),
		"new serious or critical accessibility findings",
	).toEqual([]);
	expect(
		known.filter(
			(entry) => !found.some((finding) => sameFinding(entry, finding)),
		),
		"baseline entries that match nothing",
	).toEqual([]);
}
