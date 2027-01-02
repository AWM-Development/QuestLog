import { act, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { Outlet } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	type SaveFn,
	resetSessionSavers,
	scheduleSave,
	subscribeToSaver,
} from "../features/session-log/session-saver.js";
import { renderWithRouterAndTrpc } from "../test-utils.js";
import { AppShell } from "./AppShell.js";
import { useCampaignChrome } from "./CampaignChromeContext.js";

/** Calls dockSession on mount to put the AppShell into docked state from within the provider. */
function DockTrigger({ sessionId }: { sessionId: string }) {
	const { dockSession } = useCampaignChrome();
	useEffect(() => {
		dockSession(sessionId);
	}, [dockSession, sessionId]);
	return null;
}

describe("AppShell", () => {
	it("renders the rail navigation", () => {
		renderWithRouterAndTrpc(
			[
				{
					path: "/",
					element: <AppShell />,
					children: [{ index: true, element: <p>Content</p> }],
				},
			],
			{ initialEntries: ["/"] },
		);

		expect(screen.getByRole("navigation")).toBeInTheDocument();
	});

	it("renders the main content area", () => {
		renderWithRouterAndTrpc(
			[
				{
					path: "/",
					element: <AppShell />,
					children: [{ index: true, element: <p>Main Content</p> }],
				},
			],
			{ initialEntries: ["/"] },
		);

		expect(screen.getByText("Main Content")).toBeInTheDocument();
	});

	it("renders the QuestLog logo link", () => {
		renderWithRouterAndTrpc(
			[
				{
					path: "/",
					element: <AppShell />,
					children: [{ index: true, element: <p>Content</p> }],
				},
			],
			{ initialEntries: ["/"] },
		);

		expect(screen.getByTitle("QuestLog")).toBeInTheDocument();
	});

	it("renders campaign nav icons when a campaignId is in the URL", () => {
		renderWithRouterAndTrpc(
			[
				{
					path: "/",
					element: <AppShell />,
					children: [
						{
							path: "campaign/:id",
							element: <Outlet />,
							children: [{ index: true, element: <p>Campaign Home</p> }],
						},
					],
				},
			],
			{ initialEntries: ["/campaign/abc-123"] },
		);

		expect(screen.getByTitle("Agent chat")).toBeInTheDocument();
		expect(screen.getByTitle("Session logs")).toBeInTheDocument();
		expect(screen.getByTitle("Session prep")).toBeInTheDocument();
		expect(screen.getByTitle("Entities")).toBeInTheDocument();
		expect(screen.getByTitle("Sources")).toBeInTheDocument();
		expect(screen.getByTitle("Settings")).toBeInTheDocument();
	});

	it("keeps rail campaign links correct on nested chat/:conversationId (matches prod route shape)", () => {
		renderWithRouterAndTrpc(
			[
				{
					path: "/",
					element: <AppShell />,
					children: [
						{
							path: "campaign/:id",
							element: <Outlet />,
							children: [
								{
									path: "chat/:conversationId",
									element: <p>Chat</p>,
								},
							],
						},
					],
				},
			],
			{ initialEntries: ["/campaign/abc-123/chat/conv-456"] },
		);

		expect(screen.getByTitle("Session logs")).toHaveAttribute(
			"href",
			"/campaign/abc-123/sessions",
		);
	});

	it("does not render campaign nav icons when on /campaigns", () => {
		renderWithRouterAndTrpc(
			[
				{
					path: "/campaigns",
					element: <AppShell />,
					children: [{ index: true, element: <p>List</p> }],
				},
			],
			{ initialEntries: ["/campaigns"] },
		);

		expect(screen.queryByTitle("Agent chat")).not.toBeInTheDocument();
	});

	it("renders the mascot", () => {
		renderWithRouterAndTrpc(
			[
				{
					path: "/",
					element: <AppShell />,
					children: [{ index: true, element: <p>Content</p> }],
				},
			],
			{ initialEntries: ["/"] },
		);

		expect(screen.getByTitle("Ember — idle")).toBeInTheDocument();
	});

	it("does NOT render DockedSessionPanel when isDocked=false (default state)", () => {
		renderWithRouterAndTrpc(
			[
				{
					path: "/",
					element: <AppShell />,
					children: [
						{
							path: "campaign/:id",
							element: <Outlet />,
							children: [{ path: "sessions", element: <p>Sessions</p> }],
						},
					],
				},
			],
			{ initialEntries: ["/campaign/test-id/sessions"] },
		);

		expect(screen.queryByLabelText("Docked session")).toBeNull();
	});

	it("renders DockedSessionPanel when isDocked=true and campaignId is in the URL", async () => {
		renderWithRouterAndTrpc(
			[
				{
					path: "/",
					element: <AppShell />,
					children: [
						{
							path: "campaign/:id",
							element: <Outlet />,
							children: [
								{
									path: "sessions",
									element: <DockTrigger sessionId="test-session-id" />,
								},
							],
						},
					],
				},
			],
			{ initialEntries: ["/campaign/test-id/sessions"] },
		);

		await waitFor(() => {
			expect(screen.getByLabelText("Docked session")).toBeInTheDocument();
		});
	});
});

describe("AppShell unsaved session notes", () => {
	const message = "Session notes aren't saved yet. Still trying.";
	const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
	const failsOnce = () =>
		vi.fn<SaveFn>(async () => {}).mockRejectedValueOnce(new Error("refused"));
	const openEditor = (sessionId: string) => {
		let close = () => {};
		act(() => {
			close = subscribeToSaver(sessionId, () => {});
		});
		return () => act(() => close());
	};
	const renderShell = () =>
		renderWithRouterAndTrpc([{ path: "/", element: <AppShell /> }], {
			initialEntries: ["/"],
		});

	beforeEach(() => {
		vi.useFakeTimers();
		resetSessionSavers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("shows while a save fails with no editor open, until a retry lands", async () => {
		renderShell();
		expect(screen.queryByText(message)).toBeNull();

		act(() => scheduleSave("a", "v1", failsOnce()));
		await wait(2000);
		expect(screen.getByText(message)).toBeInTheDocument();
		await wait(2000);

		expect(screen.queryByText(message)).toBeNull();
	});

	it("keeps the leave warning after the shell unmounts", async () => {
		const { unmount } = renderShell();
		act(() => scheduleSave("a", "v1", failsOnce()));

		unmount();

		const leave = () => {
			const event = new Event("beforeunload", { cancelable: true });
			window.dispatchEvent(event);
			return event.defaultPrevented;
		};
		expect(leave()).toBe(true);
		await wait(4000);
		expect(leave()).toBe(false);
	});

	it("waits for the failing session's editor to close", async () => {
		renderShell();
		const close = openEditor("a");

		act(() => scheduleSave("a", "v1", failsOnce()));
		await wait(2000);
		expect(screen.queryByText(message)).toBeNull();
		close();

		expect(screen.getByText(message)).toBeInTheDocument();
	});

	it("leaves it to another session's editor while one is open", async () => {
		renderShell();
		const close = openEditor("b");

		act(() => scheduleSave("a", "v1", failsOnce()));
		await wait(2000);
		expect(screen.queryByText(message)).toBeNull();
		close();

		expect(screen.getByText(message)).toBeInTheDocument();
	});
});
