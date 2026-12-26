import { afterEach, describe, expect, it, vi } from "vitest";
import {
	apiFetch,
	notifySignedIn,
	onSignedIn,
	onSignedOut,
} from "./api-fetch.js";

function answerWith(status: number) {
	const fetchMock = vi.fn().mockResolvedValue({ status });
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
}

async function signalsFor(input: string, status: number) {
	answerWith(status);
	const listener = vi.fn();
	const stop = onSignedOut(listener);
	await apiFetch(input);
	stop();
	return listener.mock.calls.length;
}

describe("apiFetch", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("passes the request and the response through", async () => {
		const fetchMock = answerWith(204);
		const init = { method: "POST" };

		const response = await apiFetch("/api/thing", init);

		expect(fetchMock).toHaveBeenCalledWith("/api/thing", init);
		expect(response.status).toBe(204);
	});

	it.each(["/trpc/source.list", "/api/conversation/1/stream"])(
		"signals signed out on a 401 from %s",
		async (address) => {
			expect(await signalsFor(address, 401)).toBe(1);
		},
	);

	it.each([
		["/api/auth/sign-in", 401],
		["/trpc/source.list", 403],
		["/trpc/source.list", 200],
	])("stays quiet for %s answering %i", async (address, status) => {
		expect(await signalsFor(address, status)).toBe(0);
	});

	it("stops signalling a listener that unsubscribed", async () => {
		answerWith(401);
		const listener = vi.fn();
		onSignedOut(listener)();

		await apiFetch("/trpc/source.list");

		expect(listener).not.toHaveBeenCalled();
	});
});

describe("notifySignedIn", () => {
	it("calls each listener until it unsubscribes", () => {
		const listener = vi.fn();
		const stop = onSignedIn(listener);

		notifySignedIn();
		stop();
		notifySignedIn();

		expect(listener).toHaveBeenCalledOnce();
	});
});
