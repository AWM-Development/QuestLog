import { defineConfig } from "@playwright/test";
import {
	apiPort,
	apiUrl,
	databaseUrl,
	passphrase,
	webPort,
	webUrl,
} from "./e2e/seed.js";

export default defineConfig({
	testDir: "./e2e",
	// Not `.test.` or `.spec.`, so no vitest tier picks these up.
	testMatch: "**/*.e2e.ts",
	// Under coverage/ because both git and Biome already ignore it.
	outputDir: "./coverage/playwright",
	reporter: "list",
	use: {
		baseURL: webUrl,
		// A trace would record the access token and the passphrase.
		trace: "off",
		launchOptions: {
			args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"],
		},
	},
	webServer: [
		{
			// Not the `dev` script: it needs a .env file, and would load real keys.
			command: "pnpm --filter @questlog/server exec tsx src/main.ts",
			// Answers 401 without a token, which Playwright counts as ready.
			url: `${apiUrl}/trpc/source.list`,
			env: {
				PORT: String(apiPort),
				DATABASE_URL: databaseUrl,
				OBSERVABILITY_DATABASE_URL: databaseUrl,
				MCP_ACCESS_PASSPHRASE: passphrase,
				VOYAGE_API_KEY: "dummy",
				ANTHROPIC_API_KEY: "dummy",
				// Empty counts as not set: a shell's own AWS keys would read as partly configured storage.
				BUCKET_NAME: "",
				AWS_ENDPOINT_URL_S3: "",
				AWS_ACCESS_KEY_ID: "",
				AWS_SECRET_ACCESS_KEY: "",
			},
		},
		{
			command: `pnpm exec vite --port ${webPort} --strictPort`,
			url: webUrl,
			env: { API_PROXY_TARGET: apiUrl },
		},
	],
});
