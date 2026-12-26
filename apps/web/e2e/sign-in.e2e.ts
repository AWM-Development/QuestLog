import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
	type Finding,
	WIDTHS,
	checkAccessibility,
	guardNetwork,
	screenshotWholePage,
} from "./page-checks.js";
import { passphrase, seed } from "./seed.js";

const KNOWN_A11Y_VIOLATIONS: Finding[] = [];

let data: Awaited<ReturnType<typeof seed>>;

test.beforeAll(async () => {
	data = await seed();
});

guardNetwork();

for (const width of WIDTHS) {
	test(`sign in and out at ${width}px`, async ({ page, context }) => {
		await page.setViewportSize({ width, height: 900 });
		const wanted = `/campaign/${data.campaignId}/sources`;
		const form = page.getByRole("heading", { name: "Sign in to QuestLog" });
		const submit = async (value: string) => {
			await page.getByLabel("Passphrase").fill(value);
			await page.getByRole("button", { name: "Sign in" }).click();
		};

		await page.goto(wanted);
		await expect(form).toBeVisible({ timeout: 20_000 });
		await screenshotWholePage(page, "sign-in");
		await checkAccessibility(page, KNOWN_A11Y_VIOLATIONS);

		await submit(randomUUID());
		await expect(page.getByRole("alert")).toHaveText(
			"That passphrase is wrong.",
		);
		await screenshotWholePage(page, "sign-in-wrong-passphrase");
		await checkAccessibility(page, KNOWN_A11Y_VIOLATIONS);

		await submit(passphrase);
		for (const title of data.titles) {
			// Every test file seeds these titles, each in its own campaign.
			await expect(page.getByText(title)).toBeVisible({ timeout: 20_000 });
		}
		expect(new URL(page.url()).pathname).toBe(wanted);

		// A session that ends mid-use asks over the page.
		await context.clearCookies();
		await page
			.getByRole("button", { name: "+ or paste text directly" })
			.click();
		await page.getByLabel("Source title").fill("Unsaved notes");
		await page.getByLabel("Paste content").fill("The party fled north.");
		await page.getByRole("button", { name: "Import text" }).click();
		const dialog = page.getByRole("dialog", { name: "Your session ended" });
		await expect(dialog).toBeVisible();
		await screenshotWholePage(page, "session-ended");
		await checkAccessibility(page, KNOWN_A11Y_VIOLATIONS);
		await page.keyboard.press("Escape");
		await expect(dialog).toBeVisible();

		await submit(passphrase);
		await expect(dialog).toHaveCount(0);
		await expect(page.getByLabel("Paste content")).toHaveValue(
			"The party fled north.",
		);

		await page.getByRole("button", { name: "Sign out" }).click();
		await expect(form).toBeVisible();
		await page.goto(wanted);
		await expect(form).toBeVisible({ timeout: 20_000 });
	});
}
