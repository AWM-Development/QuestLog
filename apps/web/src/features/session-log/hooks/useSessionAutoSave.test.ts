import { notifySignedIn } from "@/lib/api-fetch.js";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetSessionSavers } from "../session-saver.js";
import { useSessionAutoSave } from "./useSessionAutoSave.js";

/** A `saveFn` whose saves stay open until the test answers them. */
function controlledSave() {
	const open: { resolve: () => void; reject: (error: Error) => void }[] = [];
	const saveFn = vi.fn(
		(_sessionId: string, _content: string, _signal: AbortSignal) =>
			new Promise<void>((resolve, reject) => {
				open.push({ resolve, reject });
			}),
	);
	const answer = (ok: boolean) =>
		act(async () => {
			const save = open.shift();
			if (!save) throw new Error("no save is in flight");
			if (ok) save.resolve();
			else save.reject(new Error("offline"));
		});
	return {
		saveFn,
		sent: () => saveFn.mock.calls.map(([, content]) => content),
		succeed: () => answer(true),
		fail: () => answer(false),
	};
}

function setup(save = controlledSave()) {
	const hook = renderHook(
		({ sessionId, saveFn }) => useSessionAutoSave(sessionId, saveFn),
		{ initialProps: { sessionId: "a", saveFn: save.saveFn } },
	);
	return {
		...hook,
		save,
		type: (text: string) => act(() => hook.result.current.scheduleSave(text)),
		flush: () => act(() => hook.result.current.flushSave()),
		label: () => hook.result.current.saveState.kind,
	};
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("useSessionAutoSave", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		resetSessionSavers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("saves after a failure with no further typing", async () => {
		const { save, type, label } = setup();

		type("v1");
		await wait(2000);
		await save.fail();
		expect(label()).toBe("error");

		await wait(2000);
		expect(label()).toBe("saving");
		await save.succeed();

		expect(save.sent()).toEqual(["v1", "v1"]);
		expect(label()).toBe("saved");
		await wait(120_000);
		expect(save.sent()).toHaveLength(2);
	});

	it("saves only the latest text last when it changes during a retry", async () => {
		const { save, type, label } = setup();

		type("v1");
		await wait(2000);
		await save.fail();
		await wait(2000);

		type("v2");
		type("v3");
		await wait(2000);
		expect(save.sent()).toEqual(["v1", "v1"]);

		await save.succeed();
		expect(label()).not.toBe("saved");
		await save.succeed();

		expect(save.sent()).toEqual(["v1", "v1", "v3"]);
		expect(label()).toBe("saved");
	});

	it("doubles the delay up to 60 seconds, and a success resets it", async () => {
		const { save, type } = setup();
		const expectRetryAfter = async (ms: number) => {
			await save.fail();
			const before = save.sent().length;
			await wait(ms - 1);
			expect(save.sent()).toHaveLength(before);
			await wait(1);
			expect(save.sent()).toHaveLength(before + 1);
		};

		type("v1");
		await wait(2000);
		for (const seconds of [2, 4, 8, 16, 32, 60, 60]) {
			await expectRetryAfter(seconds * 1000);
		}
		await save.succeed();

		type("v2");
		await wait(2000);
		await expectRetryAfter(2000);
	});

	it("leaves newly typed text to the debounce instead of the retry", async () => {
		const { save, type, label } = setup();

		type("v1");
		await wait(2000);
		await save.fail();
		await wait(1500);
		type("v2");
		expect(label()).toBe("pending");
		await wait(1999);
		expect(save.sent()).toEqual(["v1"]);
		await wait(1);

		expect(save.sent()).toEqual(["v1", "v2"]);
	});

	it("retries at once when the user signs in again", async () => {
		const { save, type } = setup();

		type("v1");
		await wait(2000);
		await save.fail();
		await act(async () => notifySignedIn());

		expect(save.sent()).toEqual(["v1", "v1"]);
	});

	it("sends nothing on sign-in when everything is saved", async () => {
		const { save, type } = setup();

		type("v1");
		await wait(2000);
		await save.succeed();
		await act(async () => notifySignedIn());

		expect(save.sent()).toEqual(["v1"]);
	});

	it("saves a revert made while the newer text is being sent", async () => {
		const { save, type } = setup();

		type("v1");
		await wait(2000);
		await save.succeed();
		type("v2");
		await wait(2000);
		type("v1");
		await wait(2000);
		await save.succeed();
		await save.succeed();

		expect(save.sent()).toEqual(["v1", "v2", "v1"]);
	});

	it("drops unsent text once it is reverted to the saved text", async () => {
		const { save, type, label } = setup();

		type("v1");
		await wait(2000);
		await save.succeed();
		type("v2");
		type("v1");
		await wait(10_000);

		expect(save.sent()).toEqual(["v1"]);
		expect(label()).toBe("saved");
	});

	it("never sends waiting text older than what was typed since", async () => {
		const { save, type, flush, label } = setup();

		type("v1");
		await wait(2000);
		type("v2");
		flush();
		type("v1");
		await save.succeed();
		await wait(10_000);

		expect(save.sent()).toEqual(["v1"]);
		expect(label()).toBe("saved");
	});

	it("keeps each session's text with its own saveFn", async () => {
		const first = controlledSave();
		const second = controlledSave();
		const { type, rerender } = setup(first);

		type("a1");
		await wait(2000);
		type("a2");
		rerender({ sessionId: "b", saveFn: second.saveFn });
		type("b1");
		await wait(2000);
		// Each session has its own queue: neither waits for the other.
		expect(second.sent()).toEqual(["b1"]);

		await first.succeed();
		await first.fail();
		await second.succeed();
		await wait(2000);
		await first.succeed();
		await wait(120_000);

		expect(first.sent()).toEqual(["a1", "a2", "a2"]);
		expect(second.sent()).toEqual(["b1"]);
		expect(first.saveFn.mock.calls.every(([id]) => id === "a")).toBe(true);
		expect(second.saveFn.mock.calls.every(([id]) => id === "b")).toBe(true);
	});

	it("saves identical text again for another session", async () => {
		const first = controlledSave();
		const second = controlledSave();
		const { type, rerender } = setup(first);

		type("same");
		await wait(2000);
		await first.succeed();
		rerender({ sessionId: "b", saveFn: second.saveFn });
		type("same");
		await wait(2000);

		expect(second.sent()).toEqual(["same"]);
		expect(first.sent()).toEqual(["same"]);
	});

	it("sends a flush made during a save even after unmount", async () => {
		const { save, type, flush, unmount } = setup();

		type("v1");
		await wait(2000);
		type("v2");
		flush();
		unmount();
		await save.succeed();

		expect(save.sent()).toEqual(["v1", "v2"]);
	});

	it("sends a flushed text once more if its save in flight fails", async () => {
		const { save, type, flush, unmount } = setup();

		type("v1");
		await wait(2000);
		flush();
		unmount();
		await save.fail();

		expect(save.sent()).toEqual(["v1", "v1"]);
	});

	it("keeps retrying after unmount until the text is saved", async () => {
		const { save, type, unmount } = setup();

		type("v1");
		await wait(2000);
		await save.fail();
		unmount();
		await save.fail();
		await wait(4000);
		await save.succeed();
		await wait(120_000);
		await act(async () => notifySignedIn());

		expect(save.sent()).toEqual(["v1", "v1", "v1"]);
	});

	it("schedules a retry for a save that fails after unmount", async () => {
		const { save, type, unmount } = setup();

		type("v1");
		await wait(2000);
		unmount();
		await save.fail();
		await save.fail();
		await wait(2000);

		expect(save.sent()).toEqual(["v1", "v1", "v1"]);
	});

	it("shares one queue between editors of the same session", async () => {
		const save = controlledSave();
		const first = setup(save);
		first.type("v1");
		await wait(2000);
		first.type("v2");
		first.unmount();

		const second = setup(save);
		expect(second.result.current.unsavedText).toBe("v2");
		second.type("v3");
		await wait(2000);
		expect(save.sent()).toEqual(["v1"]);
		await save.succeed();
		await save.succeed();

		expect(save.sent()).toEqual(["v1", "v3"]);
		expect(second.result.current.unsavedText).toBeUndefined();
		expect(second.label()).toBe("saved");
	});

	it("uses the newly mounted editor's saveFn for a retry", async () => {
		const first = controlledSave();
		const second = controlledSave();
		const a = setup(first);
		a.type("v1");
		await wait(2000);
		await first.fail();
		a.unmount();
		setup(second);
		await first.fail();
		await wait(4000);

		expect(second.sent()).toEqual(["v1"]);
	});

	it("says that another session isn't saved until it is", async () => {
		const first = controlledSave();
		const second = controlledSave();
		const { type, rerender, result } = setup(first);

		type("a1");
		rerender({ sessionId: "b", saveFn: second.saveFn });
		await first.fail();
		const other = {
			kind: "error",
			message: "Another session isn't saved yet — retrying...",
		};
		expect(result.current.saveState).toEqual(other);
		await wait(2000);
		expect(result.current.saveState).toEqual(other);
		await first.succeed();

		expect(result.current.saveState.kind).toBe("idle");
	});

	it("does nothing without a session id", async () => {
		const save = controlledSave();
		const { result } = renderHook(() =>
			useSessionAutoSave(undefined, save.saveFn),
		);

		act(() => result.current.scheduleSave("v1"));
		act(() => result.current.flushSave());
		await wait(10_000);

		expect(save.sent()).toEqual([]);
		expect(result.current.saveState.kind).toBe("idle");
		expect(result.current.unsavedText).toBeUndefined();
	});
});
