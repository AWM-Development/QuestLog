import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppShell } from "./layouts/AppShell.js";
import { TrpcTestProvider, renderWithRouterAndTrpc } from "./test-utils.js";

describe("App", () => {
	it("renders the QuestLog brand", () => {
		renderWithRouterAndTrpc(
			[
				{
					path: "/",
					element: <AppShell />,
					children: [{ index: true, element: <p>Home</p> }],
				},
			],
			{ initialEntries: ["/"] },
		);

		expect(screen.getByTitle("QuestLog")).toBeInTheDocument();
	});

	it("sends a signed-out visitor from any page to sign-in", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response('{"signedIn":false}')),
		);
		// jsdom's AbortSignal is not the one Node's Request accepts, which stops
		// the data router navigating under test.
		const NodeRequest = Request;
		vi.stubGlobal(
			"Request",
			class extends NodeRequest {
				constructor(input: RequestInfo | URL, init?: RequestInit) {
					super(input, { ...init, signal: undefined });
				}
			},
		);
		// The router reads the address when it is first imported.
		window.history.pushState({}, "", "/campaign/abc/sources");
		const { default: App } = await import("./App.js");

		render(
			<TrpcTestProvider>
				<App />
			</TrpcTestProvider>,
		);

		expect(await screen.findByLabelText("Passphrase")).toBeInTheDocument();
		expect(window.location.search).toBe(
			`?next=${encodeURIComponent("/campaign/abc/sources")}`,
		);
		vi.unstubAllGlobals();
	});
});
