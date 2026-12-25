import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		alias: {
			"@": path.resolve(__dirname, "./src"),
		},
	},
	test: {
		globals: true,
		environment: "jsdom",
		// Vitest blanks CSS by default; the board test reads index.css as text.
		css: { include: [/index\.css/] },
		setupFiles: ["./src/test-setup.ts"],
		env: {
			VITE_API_URL: "http://localhost:3000/trpc",
		},
	},
});
