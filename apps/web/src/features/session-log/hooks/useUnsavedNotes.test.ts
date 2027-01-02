import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	resetSessionSavers,
	scheduleSave,
	subscribeToSaver,
} from "../session-saver.js";
import { useUnsavedNotes } from "./useUnsavedNotes.js";

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function asksBeforeLeaving() {
	const event = new Event("beforeunload", { cancelable: true });
	window.dispatchEvent(event);
	return event.defaultPrevented;
}

describe("useUnsavedNotes", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		resetSessionSavers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("asks before leaving only while text is unsaved", async () => {
		renderHook(() => useUnsavedNotes());
		expect(asksBeforeLeaving()).toBe(false);

		act(() =>
			scheduleSave(
				"a",
				"v1",
				vi.fn(async () => {}),
			),
		);
		expect(asksBeforeLeaving()).toBe(true);
		await wait(2000);

		expect(asksBeforeLeaving()).toBe(false);
	});

	it("asks while the session's editor is still open", () => {
		renderHook(() => useUnsavedNotes());

		act(() => {
			subscribeToSaver("a", () => {});
			scheduleSave(
				"a",
				"v1",
				vi.fn(async () => {}),
			);
		});

		expect(asksBeforeLeaving()).toBe(true);
	});
});
