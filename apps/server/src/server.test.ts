import { createTestDb } from "@questlog/core/db/test-helpers.js";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./server.js";

const { db, close } = createTestDb();

afterAll(async () => {
	await close();
});

describe("server", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	async function health() {
		const app = buildApp({ db });
		const response = await app.inject({ method: "GET", url: "/health" });
		expect(response.statusCode).toBe(200);
		return response.json();
	}

	it("GET /health names the commit the image was built from", async () => {
		const sha = "a".repeat(40);
		vi.stubEnv("BUILD_COMMIT", sha);
		expect(await health()).toEqual({ status: "ok", commit: sha });
	});

	it.each([undefined, ""])(
		"GET /health says unknown when the commit is %j",
		async (value) => {
			vi.stubEnv("BUILD_COMMIT", value);
			expect(await health()).toEqual({ status: "ok", commit: "unknown" });
		},
	);
});
