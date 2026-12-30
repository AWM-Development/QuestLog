import { type Page, expect, test } from "@playwright/test";
import {
	WIDTHS,
	checkAccessibility,
	guardNetwork,
	screenshotWholePage,
	signIn,
} from "./page-checks.js";
import { seed } from "./seed.js";

let data: Awaited<ReturnType<typeof seed>>;

test.beforeAll(async () => {
	data = await seed();
});

guardNetwork();

async function open(page: Page, width: number, path: string) {
	await page.setViewportSize({ width, height: 900 });
	await signIn(page);
	await page.goto(`/campaign/${data.campaignId}/${path}`);
}

async function check(page: Page, name: string) {
	await screenshotWholePage(page, name);
	await checkAccessibility(page, []);
}

// Content is waited for as attached, not visible: at 375px the fixed columns
// beside the chat header and the editor leave their text no width.
const loaded = { timeout: 20_000 };

for (const width of WIDTHS) {
	test(`empty chat at ${width}px`, async ({ page }) => {
		await open(page, width, "chat");
		await expect(page.getByText("What would you like to explore?")).toBeVisible(
			loaded,
		);
		await expect(page.getByText("UI test campaign")).toBeVisible(loaded);
		await check(page, "chat-empty");
	});

	test(`conversation at ${width}px`, async ({ page }) => {
		await open(page, width, `chat/${data.conversationId}`);
		await expect(page.getByText(data.conversationTitle)).toBeAttached(loaded);
		await check(page, "chat-conversation");
	});

	test(`session list at ${width}px`, async ({ page }) => {
		await open(page, width, "sessions");
		await expect(page.getByText(data.sessionTitle)).toBeVisible(loaded);
		await check(page, "session-list");
	});

	test(`session with text at ${width}px`, async ({ page }) => {
		await open(page, width, `sessions/${data.sessionId}`);
		await expect(page.getByText(data.sessionText)).toBeAttached(loaded);
		await check(page, "session-editor");
	});

	test(`empty session at ${width}px`, async ({ page }) => {
		await open(page, width, `sessions/${data.emptySessionId}`);
		await expect(page.getByTestId("session-empty-state")).toBeVisible(loaded);
		await check(page, "session-empty");
	});

	test(`docked session at ${width}px`, async ({ page }) => {
		await open(page, width, `sessions/${data.sessionId}`);
		await expect(page.getByText(data.sessionText)).toBeAttached(loaded);
		await page.getByRole("button", { name: "Dock", exact: true }).click();
		await expect(page).toHaveURL(/\/sessions$/);
		const dock = page.getByRole("complementary", { name: "Docked session" });
		await expect(dock.getByText(data.sessionText)).toBeAttached(loaded);
		await check(page, "session-docked");
	});
}

// Below 1200px the drawer closes itself.
test("conversation drawer at 1280px", async ({ page }) => {
	await open(page, 1280, `chat/${data.conversationId}`);
	await page.getByRole("button", { name: "Open drawer" }).click();
	await expect(page.getByText("Conversations", { exact: true })).toBeVisible();
	await expect(
		page.getByText("Just now").or(page.getByText(/ ago$/)),
	).toBeVisible(loaded);
	await check(page, "chat-drawer");
});
