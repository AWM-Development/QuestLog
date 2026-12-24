import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { type Page, expect, test } from "@playwright/test";
import { apiUrl, seed } from "./seed.js";

const WIDTHS = [375, 768, 1280];
const WEB_ROOT = fileURLToPath(new URL("..", import.meta.url));
// index.html links Google Fonts. Answered here, so nothing is sent; screenshots
// use the fallback fonts.
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];
// Serious and critical axe findings already on the page, as "rule: selector",
// the same at all three widths. Anything else fails.
const KNOWN_A11Y_VIOLATIONS = [
	// The status dot on each source row: aria-label on a div with no role.
	'aria-prohibited-attr: div:nth-child(1) > div > div[aria-label="Imported"]',
	'aria-prohibited-attr: div:nth-child(2) > div > div[aria-label="Imported"]',
	// --text-muted on the dark backgrounds: 3.37:1, and 2.98:1 in source rows.
	'color-contrast: button[data-dragging="false"] > span:nth-child(3)',
	"color-contrast: div:nth-child(1) > span",
	"color-contrast: div:nth-child(1) > div > div:nth-child(2) > p:nth-child(2)",
	"color-contrast: div:nth-child(2) > div > div:nth-child(2) > p:nth-child(2)",
	"color-contrast: section:nth-child(5) > div > p:nth-child(2)",
	"color-contrast: p:nth-child(3)",
];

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
				v.nodes.map((node) => `${v.id}: ${node.target.join(" ")}`),
			);
		expect(
			found.filter((finding) => !KNOWN_A11Y_VIOLATIONS.includes(finding)),
			"new serious or critical accessibility findings",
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
