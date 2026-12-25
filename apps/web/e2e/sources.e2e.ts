import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
	type Finding,
	WEB_ROOT,
	WIDTHS,
	checkAccessibility,
	guardNetwork,
	screenshotWholePage,
	signIn,
} from "./page-checks.js";
import { apiUrl, seed, webUrl } from "./seed.js";

const KNOWN_A11Y_VIOLATIONS: Finding[] = [];
const KNOWN_ERROR_STATE_VIOLATIONS: Finding[] = [];

let data: Awaited<ReturnType<typeof seed>>;

test.beforeAll(async () => {
	data = await seed();
});

guardNetwork();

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

		await screenshotWholePage(page, "sources");
		await checkAccessibility(page, KNOWN_A11Y_VIOLATIONS);
	});

	test(`sources page load failure at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await signIn(page, data.accessToken);
		// A batched call names every procedure in the path, so match anywhere in it.
		await page.route(/\/trpc\/[^?]*source\.list/, (route) =>
			route.fulfill({
				status: 500,
				headers: { "access-control-allow-origin": webUrl },
				body: "",
			}),
		);
		await page.goto(`/campaign/${data.campaignId}/sources`);
		await expect(page.getByText("Failed to load sources")).toBeVisible({
			timeout: 20_000,
		});

		await screenshotWholePage(page, "sources-load-failure");
		await checkAccessibility(page, KNOWN_ERROR_STATE_VIOLATIONS);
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
