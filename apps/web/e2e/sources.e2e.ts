import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { type Page, expect, test } from "@playwright/test";
import { apiUrl, seed } from "./seed.js";

type Finding = { rule: string; target: string; html: string };

const WIDTHS = [375, 768, 1280];
const WEB_ROOT = fileURLToPath(new URL("..", import.meta.url));
// index.html links Google Fonts. Answered here, so nothing is sent; screenshots
// use the fallback fonts.
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];
// Serious and critical axe findings accepted on the page, the same at all three
// widths. A finding is known only when all three fields match; any other fails,
// and so does an entry that matches nothing.
const KNOWN_A11Y_VIOLATIONS: Finding[] = [];

function sameFinding(a: Finding, b: Finding) {
	return a.rule === b.rule && a.target === b.target && a.html === b.html;
}

/** Stands in for website sign-in (T-223): the token is added in the browser, to API calls only. */
async function signIn(page: Page, accessToken: string) {
	await page.route(`${apiUrl}/trpc/**`, (route) =>
		route.fallback({
			headers: {
				...route.request().headers(),
				authorization: `Bearer ${accessToken}`,
			},
		}),
	);
}

let data: Awaited<ReturnType<typeof seed>>;
let outsideRequests: string[];

test.beforeAll(async () => {
	data = await seed();
});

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

for (const width of WIDTHS) {
	test(`sources page at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await signIn(page, data.accessToken);
		await page.goto(`/campaign/${data.campaignId}/sources`);

		const loadError = page.getByText("Failed to load sources");
		const firstTitle = page.getByText(data.titles[0] as string);
		await expect(firstTitle.or(loadError)).toBeVisible({ timeout: 20_000 });
		await expect(loadError).toHaveCount(0);
		for (const title of data.titles) {
			await expect(page.getByText(title)).toBeVisible();
		}

		// The page scrolls inside <main>, so grow the window to show all of it.
		const contentHeight = await page
			.locator("main")
			.evaluate((main) => main.scrollHeight);
		await page.setViewportSize({ width, height: Math.max(900, contentHeight) });
		await page.screenshot({
			path: join(WEB_ROOT, `screenshots/sources-${width}.png`),
			animations: "disabled",
		});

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
				(finding) =>
					!KNOWN_A11Y_VIOLATIONS.some((known) => sameFinding(known, finding)),
			),
			"new serious or critical accessibility findings",
		).toEqual([]);
		expect(
			KNOWN_A11Y_VIOLATIONS.filter(
				(known) => !found.some((finding) => sameFinding(known, finding)),
			),
			"baseline entries that match nothing",
		).toEqual([]);
	});
}

test("production bundle holds no access token", ({
	browserName: _,
}, testInfo) => {
	const outDir = testInfo.outputPath("bundle");
	execFileSync("pnpm", ["exec", "vite", "build", "--outDir", outDir], {
		cwd: WEB_ROOT,
		env: { ...process.env, VITE_API_URL: `${apiUrl}/trpc` },
	});
	const bundle = readdirSync(outDir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8"))
		.join("\n");

	// Shows the search is reading the built app.
	expect(bundle).toContain(`${apiUrl}/trpc`);
	expect(bundle.includes(data.accessToken)).toBe(false);
});
