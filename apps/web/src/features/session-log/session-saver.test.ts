import { notifySignedIn } from "@/lib/api-fetch.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	flushSave,
	getSaveState,
	getUnsavedText,
	resetSessionSavers,
	scheduleSave,
	subscribeToSaver,
} from "./session-saver.js";

const neverAnswers = () =>
	vi.fn(
		(_sessionId: string, _content: string, _signal: AbortSignal) =>
			new Promise<void>(() => {}),
	);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("session saver", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		resetSessionSavers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("fails and aborts a save unanswered for 30 seconds, then retries it", async () => {
		const save = neverAnswers();

		scheduleSave("a", "v1", save);
		await wait(2000 + 29_999);
		expect(save.mock.calls[0]?.[2].aborted).toBe(false);
		await wait(1);

		expect(save.mock.calls[0]?.[2].aborted).toBe(true);
		expect(getSaveState("a").kind).toBe("error");
		expect(getUnsavedText("a")).toBe("v1");
		await wait(2000);
		expect(save).toHaveBeenCalledTimes(2);
	});

	it("keeps the text unsaved until the save resolves", async () => {
		let resolve = () => {};
		const save = () =>
			new Promise<void>((done) => {
				resolve = done;
			});

		scheduleSave("a", "v1", save);
		flushSave("a");
		expect(getUnsavedText("a")).toBe("v1");
		resolve();
		await wait(0);

		expect(getUnsavedText("a")).toBeUndefined();
	});

	it("forgets a session once it is saved and nobody subscribes", async () => {
		const save = vi.fn(async () => {});
		const unsubscribe = subscribeToSaver("a", () => {});

		scheduleSave("a", "v1", save);
		await wait(2000);
		expect(getSaveState("a").kind).toBe("saved");
		unsubscribe();

		expect(getSaveState("a").kind).toBe("idle");
		await notifySignedIn();
		expect(save).toHaveBeenCalledTimes(1);
	});

	it("forgets a session nobody watches as soon as its text lands", async () => {
		scheduleSave(
			"a",
			"v1",
			vi.fn(async () => {}),
		);
		await wait(2000);

		expect(getSaveState("a").kind).toBe("idle");
	});
});
