import { defineConfig } from "vitest/config";
import { testDbUrl } from "../core/src/db/test-db-url.js";

/** For `contract:update` only: listing tools needs no running database. */
export default defineConfig({
	test: {
		include: ["src/contract/*.test.ts"],
		env: { DATABASE_URL: testDbUrl("questlog_test_mcp") },
	},
});
