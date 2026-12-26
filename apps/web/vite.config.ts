import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The website calls the API by relative address, so dev forwards those calls.
// `changeOrigin` must stay off: Docs/implementation-notes.d/T-224.md.
const apiProxy = {
	target: process.env.API_PROXY_TARGET ?? "http://localhost:3000",
	changeOrigin: false,
};

export default defineConfig({
	server: { proxy: { "/api": apiProxy, "/trpc": apiProxy } },
	plugins: [react(), tailwindcss()],
	resolve: {
		alias: {
			"@": "/src",
		},
	},
});
