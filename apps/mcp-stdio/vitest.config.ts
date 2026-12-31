import { configDefaults, defineConfig } from "vitest/config";
import { testDbUrl } from "../../packages/core/src/db/test-db-url.js";

/**
 * Default test tier: unit + integration (real DB, mocked external APIs).
 * `*.e2e.test.ts` (real DB + real Voyage API) is excluded here — it has its
 * own config (vitest.e2e.config.ts) and its own script (`test:e2e`), run on
 * a schedule rather than every PR. See Docs/IMPLEMENTATION_NOTES.md.
 */
export default defineConfig({
	test: {
		globals: true,
		sequence: { concurrent: false },
		// The default tier covers this wrapper: startup handling and the stdio
		// contract. The tools themselves are tested in packages/mcp.
		// Relative path required, not an alias — Vitest's globalSetup loader
		// bypasses Vite's resolver. Cross-package import is intentional. Why:
		// Docs/IMPLEMENTATION_NOTES.md § T-027.
		globalSetup: ["../../packages/core/src/db/global-setup.ts"],
		exclude: [...configDefaults.exclude, "**/*.e2e.test.ts"],
		env: {
			// Own physical database, isolated from every other package's
			// (apps/server's questlog_test_server, packages/core's
			// questlog_test_core) — turbo runs all suites concurrently with
			// no ordering between them, so sharing a DB would make an
			// unscoped mutation (e.g. a literal-empty-table assertion)
			// unsafe here. See Docs/IMPLEMENTATION_NOTES.md § T-018 / T-026 /
			// T-071.
			DATABASE_URL: testDbUrl("questlog_test_mcp"),
			// Empty counts as not set: a shell's own AWS keys would read as partly configured storage.
			BUCKET_NAME: "",
			AWS_ENDPOINT_URL_S3: "",
			AWS_ACCESS_KEY_ID: "",
			AWS_SECRET_ACCESS_KEY: "",
		},
	},
});
