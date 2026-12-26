import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => {
	const open: { resolve: () => void; reject: (error: Error) => void }[] = [];
	const save = vi.fn(
		(
			_input: { id: string; content: string },
			_options?: { signal?: AbortSignal },
		) =>
			new Promise<void>((resolve, reject) => {
				open.push({ resolve, reject });
			}),
	);
	return { open, save, cache: new Map<string, { content: string }>() };
});

const chrome = vi.hoisted(() => ({ activeSessionId: "" }));

vi.mock("@/layouts/CampaignChromeContext.js", () => ({
	useCampaignChrome: () => ({
		activeSessionId: chrome.activeSessionId,
		setActiveSessionId: vi.fn(),
		expandNotesToFull: vi.fn(),
		collapseNotesFromFull: vi.fn(),
		undock: vi.fn(),
	}),
}));

// The real editor's part here: it reads `content` once, on mount.
vi.mock("../editor/SessionEditor.js", () => ({
	SessionEditor: ({
		content,
		onContentChange,
	}: { content: string; onContentChange: (json: string) => void }) => (
		<textarea
			aria-label="notes"
			defaultValue={content}
			onChange={(e) => onContentChange(e.target.value)}
		/>
	),
}));

vi.mock("@/lib/trpc.js", () => {
	const mutation = () => ({
		mutate: vi.fn(),
		mutateAsync: server.save,
		isPending: false,
	});
	const utils = {
		session: {
			getById: {
				invalidate: vi.fn(),
				cancel: vi.fn(),
				setData: vi.fn(
					(
						{ id }: { id: string },
						update: (old: { content: string }) => { content: string },
					) => {
						const old = server.cache.get(id);
						if (old) server.cache.set(id, update(old));
					},
				),
			},
			list: { invalidate: vi.fn() },
		},
		client: { session: { update: { mutate: server.save } } },
	};
	return {
		trpc: {
			session: {
				getById: {
					useQuery: ({ id }: { id: string }) => ({
						data: server.cache.get(id),
						isLoading: false,
					}),
				},
				list: {
					useQuery: () => ({
						data: [{ id: "a" }],
						isLoading: false,
						isSuccess: true,
					}),
				},
				create: { useMutation: mutation },
				update: { useMutation: mutation },
				finalize: { useMutation: mutation },
			},
			useUtils: () => utils,
		},
	};
});

import { resetSessionSavers } from "../../session-saver.js";
import { SessionNotesPanel } from "./SessionNotesPanel.js";

function session(id: string) {
	return {
		id,
		sessionNumber: 1,
		date: new Date(2026, 2, 15),
		title: id,
		summary: null,
		content: "",
		tags: [],
		status: "draft",
	};
}

const renderPanel = () => render(<SessionNotesPanel campaignId="c" />);
const notes = () => screen.getByLabelText("notes") as HTMLTextAreaElement;
const type = (text: string) =>
	act(async () => {
		fireEvent.change(notes(), { target: { value: text } });
	});
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const sent = () =>
	server.save.mock.calls.map(([input]) => [input.id, input.content]);
const answer = (ok: boolean) =>
	act(async () => {
		const save = server.open.shift();
		if (!save) throw new Error("no save is in flight");
		if (ok) save.resolve();
		else save.reject(new Error("offline"));
		await vi.advanceTimersByTimeAsync(0);
	});

describe("SessionNotesPanel saving", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		resetSessionSavers();
		server.open.length = 0;
		server.save.mockClear();
		server.cache.clear();
		server.cache.set("a", session("a"));
		server.cache.set("b", session("b"));
		chrome.activeSessionId = "a";
	});
	afterEach(() => {
		cleanup();
		vi.useRealTimers();
	});

	it("opens a new editor with the newest text and saves it after the save under way", async () => {
		const first = renderPanel();
		await type("v1");
		await wait(2000);
		await type("v2");
		first.unmount();
		renderPanel();

		expect(notes().value).toBe("v2");
		await type("v3");
		await wait(2000);
		expect(sent()).toEqual([["a", "v1"]]);

		await answer(true);
		await answer(true);

		expect(sent()).toEqual([
			["a", "v1"],
			["a", "v3"],
		]);
		expect(server.cache.get("a")?.content).toBe("v3");
	});

	it("saves text typed less than two seconds before the panel closes", async () => {
		const panel = renderPanel();
		await type("v1");
		await wait(500);
		panel.unmount();
		await wait(0);

		expect(sent()).toEqual([["a", "v1"]]);
	});

	it("keeps retrying after the panel closes during a retry", async () => {
		const panel = renderPanel();
		await type("v1");
		await wait(2000);
		await answer(false);
		panel.unmount();
		await answer(false);
		await wait(4000);
		await answer(true);

		expect(sent()).toHaveLength(3);
		expect(server.cache.get("a")?.content).toBe("v1");
	});

	it("retries the session left behind, and says so until it lands", async () => {
		const panel = renderPanel();
		await type("v1");
		chrome.activeSessionId = "b";
		await act(async () => panel.rerender(<SessionNotesPanel campaignId="c" />));
		await answer(false);

		expect(screen.getByText(/another session isn't saved yet/i)).toBeTruthy();
		await wait(2000);
		await answer(true);

		expect(sent()).toEqual([
			["a", "v1"],
			["a", "v1"],
		]);
		expect(screen.queryByText(/another session/i)).toBeNull();
	});

	it("aborts a save that never answers at 30 seconds and sends the newest text", async () => {
		renderPanel();
		await type("v1");
		await wait(2000);
		await type("v2");
		await wait(29_999);
		expect(sent()).toEqual([["a", "v1"]]);

		await wait(1);

		expect(server.save.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
		expect(sent()).toEqual([
			["a", "v1"],
			["a", "v2"],
		]);
	});
});
