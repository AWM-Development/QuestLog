import { expect, test } from "@playwright/test";
import {
	type Finding,
	WIDTHS,
	checkAccessibility,
	guardNetwork,
	screenshotWholePage,
	signIn,
} from "./page-checks.js";
import { seed } from "./seed.js";

const KNOWN_A11Y_VIOLATIONS: Finding[] = [];

let data: Awaited<ReturnType<typeof seed>>;

test.beforeAll(async () => {
	data = await seed();
});

guardNetwork();

for (const width of WIDTHS) {
	test(`campaign list at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await signIn(page, data.accessToken);
		await page.goto("/campaigns");
		// Every test file seeds a campaign of this name.
		await expect(page.getByText("UI test campaign").first()).toBeVisible({
			timeout: 20_000,
		});

		await screenshotWholePage(page, "campaigns");
		await checkAccessibility(page, KNOWN_A11Y_VIOLATIONS);
	});
}
