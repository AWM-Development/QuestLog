import { defineConfig } from "vitest/config";

// Most tests here spawn real scripts, which pass 5s when another lane's suites
// are running on the same machine.
export default defineConfig({
	test: { testTimeout: 30_000, setupFiles: ["./src/test-setup.ts"] },
});
