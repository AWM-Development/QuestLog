import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSaveSessionContent } from "./useSaveSessionContent.js";

const { calls, utils } = vi.hoisted(() => {
	const calls: unknown[][] = [];
	const record =
		(name: string) =>
		async (...args: unknown[]) => {
			calls.push([name, ...args]);
		};
	const utils = {
		client: { session: { update: { mutate: record("mutate") } } },
		session: {
			getById: {
				cancel: record("cancel"),
				setData: (...args: unknown[]) => calls.push(["setData", ...args]),
				invalidate: record("invalidate getById"),
			},
			list: { invalidate: record("invalidate list") },
		},
	};
	return { calls, utils };
});

vi.mock("../../../lib/trpc.js", () => ({ trpc: { useUtils: () => utils } }));

const version = { writer: "w", number: 3 };

function setup() {
	const { result } = renderHook(() => useSaveSessionContent("c"));
	return (signal: AbortSignal) =>
		act(() => result.current("a", "v2", signal, version));
}

describe("useSaveSessionContent", () => {
	beforeEach(() => {
		calls.length = 0;
	});

	it("saves, stops older reads, then writes the cache and refreshes", async () => {
		const { signal } = new AbortController();

		await setup()(signal);

		expect(calls.map(([name]) => name)).toEqual([
			"mutate",
			"cancel",
			"setData",
			"invalidate getById",
			"invalidate list",
		]);
		expect(calls[0]).toEqual([
			"mutate",
			{ id: "a", content: "v2", contentVersion: version },
			{ signal },
		]);
		expect(calls[1]).toEqual(["cancel", { id: "a" }]);
		const update = calls[2]?.[2] as (old?: object) => object | undefined;
		expect(update({ id: "a", content: "v1" })).toEqual({
			id: "a",
			content: "v2",
		});
		expect(update(undefined)).toBeUndefined();
		expect(calls[4]).toEqual(["invalidate list", { campaignId: "c" }]);
	});

	it("leaves the cache to a refetch when the save ran out of time", async () => {
		const controller = new AbortController();
		controller.abort();

		await setup()(controller.signal);

		expect(calls.map(([name]) => name)).not.toContain("setData");
		expect(calls.map(([name]) => name)).toContain("invalidate getById");
	});

	it("rejects a refused save and writes nothing to the cache", async () => {
		vi.spyOn(utils.client.session.update, "mutate").mockRejectedValueOnce(
			new Error("refused"),
		);
		const { signal } = new AbortController();

		await expect(setup()(signal)).rejects.toThrow("refused");

		expect(calls).toEqual([]);
	});
});
