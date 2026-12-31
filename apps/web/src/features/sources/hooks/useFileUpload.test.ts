import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFileUpload } from "./useFileUpload.js";

const { apiFetch, deleteSource, utils } = vi.hoisted(() => {
	const deleteSource = vi.fn(async () => {});
	const utils = {
		client: { source: { delete: { mutate: deleteSource } } },
		source: {
			checkDuplicate: { fetch: async () => ({ id: "old-source" }) },
			list: { invalidate: async () => {} },
		},
	};
	return { apiFetch: vi.fn(), deleteSource, utils };
});

vi.mock("@/lib/trpc.js", () => ({ trpc: { useUtils: () => utils } }));
vi.mock("@/lib/api-fetch.js", () => ({ apiFetch }));

async function replaceDuplicate() {
	const { result } = renderHook(() => useFileUpload("c"));
	const file = new File(["lore"], "lore.txt", { type: "text/plain" });
	// jsdom's File has no arrayBuffer.
	file.arrayBuffer = async () => new ArrayBuffer(4);

	await act(() => result.current.uploadFiles([file]));
	await waitFor(() =>
		expect(result.current.queueItems[0]?.state).toBe("waiting-duplicate"),
	);
	const [item] = result.current.queueItems;
	if (!item) throw new Error("no queued item");
	await act(() => result.current.resolveDuplicate(item, "replace"));
	return result;
}

describe("useFileUpload replace", () => {
	beforeEach(() => {
		apiFetch.mockReset();
		deleteSource.mockClear();
		vi.stubGlobal("crypto", {
			subtle: { digest: async () => new ArrayBuffer(32) },
		});
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("keeps the old source when the upload is refused", async () => {
		apiFetch.mockResolvedValue(
			new Response(JSON.stringify({ error: "Too many pages" }), {
				status: 500,
			}),
		);

		const result = await replaceDuplicate();

		expect(deleteSource).not.toHaveBeenCalled();
		expect(result.current.queueItems).toMatchObject([
			{ state: "error", errorMessage: "Too many pages" },
		]);
	});

	it("keeps the old source when the network fails", async () => {
		apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));

		const result = await replaceDuplicate();

		expect(deleteSource).not.toHaveBeenCalled();
		expect(result.current.queueItems).toMatchObject([
			{ state: "error", errorMessage: "Network error" },
		]);
	});

	it("deletes the old source after a successful upload", async () => {
		apiFetch.mockResolvedValue(new Response("{}", { status: 200 }));

		const result = await replaceDuplicate();

		expect(deleteSource).toHaveBeenCalledExactlyOnceWith({ id: "old-source" });
		expect(result.current.queueItems).toEqual([]);
	});
});
