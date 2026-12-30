import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Rail } from "./Rail.js";

const listUseQuery = vi.fn();

vi.mock("../lib/trpc.js", () => ({
	trpc: {
		session: {
			list: {
				useQuery: (...args: unknown[]) => listUseQuery(...args),
			},
		},
	},
}));

function renderRail(
	campaignId: string | undefined,
	queryClient = new QueryClient(),
	path = "/",
) {
	return render(
		<QueryClientProvider client={queryClient}>
			<MemoryRouter initialEntries={[path]}>
				<Routes>
					<Route path="/" element={<Rail campaignId={campaignId} />} />
					<Route path="/sign-in" element={<p>Sign-in page</p>} />
					<Route
						path="/campaign/:id/chat"
						element={<Rail campaignId={campaignId} />}
					/>
				</Routes>
			</MemoryRouter>
		</QueryClientProvider>,
	);
}

describe("Rail", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		listUseQuery.mockReturnValue({ data: [] });
	});

	it("subscribes to session.list with staleTime when a campaign is active", () => {
		renderRail("camp-1");
		expect(listUseQuery).toHaveBeenCalledWith(
			{ campaignId: "camp-1" },
			expect.objectContaining({ enabled: true, staleTime: 60_000 }),
		);
	});

	it("disables session.list when there is no campaign", () => {
		renderRail(undefined);
		expect(listUseQuery).toHaveBeenCalledWith(
			{ campaignId: "" },
			expect.objectContaining({ enabled: false }),
		);
	});

	it("does not show a draft dot when there is no draft session", () => {
		listUseQuery.mockReturnValue({
			data: [{ status: "finalized" }, { status: "finalized" }],
		});
		renderRail("camp-1");
		expect(
			screen.queryByLabelText("Draft session in progress"),
		).not.toBeInTheDocument();
	});

	it("shows a draft dot on Session logs when any session is draft", () => {
		listUseQuery.mockReturnValue({
			data: [{ status: "finalized" }, { status: "draft" }],
		});
		renderRail("camp-1");
		expect(
			screen.getByLabelText("Draft session in progress"),
		).toBeInTheDocument();
	});

	it("does not show a draft dot while list data is still loading", () => {
		listUseQuery.mockReturnValue({ data: undefined });
		renderRail("camp-1");
		expect(
			screen.queryByLabelText("Draft session in progress"),
		).not.toBeInTheDocument();
	});

	it("exposes the draft dot as an image, so its label is announced", () => {
		listUseQuery.mockReturnValue({ data: [{ status: "draft" }] });
		renderRail("camp-1");
		expect(
			screen.getByRole("img", { name: "Draft session in progress" }),
		).toBeInTheDocument();
	});

	describe("icon hover colour", () => {
		it.each(["Agent chat", "Combat tracker", "Settings"])(
			"turns %s to the primary text colour while hovered",
			(title) => {
				renderRail("camp-1");
				const link = screen.getByTitle(title);
				expect(link.style.color).toBe("var(--text-secondary)");

				fireEvent.mouseEnter(link);
				expect(link.style.color).toBe("var(--text-primary)");

				fireEvent.mouseLeave(link);
				expect(link.style.color).toBe("var(--text-secondary)");
			},
		);

		it("leaves the active icon in the accent colour", () => {
			renderRail("camp-1", undefined, "/campaign/camp-1/chat");
			const link = screen.getByTitle("Agent chat");

			fireEvent.mouseEnter(link);
			expect(link.style.color).toBe("var(--accent)");
		});
	});

	describe("sign out", () => {
		afterEach(() => {
			vi.unstubAllGlobals();
		});

		function answerSignOut(status: number) {
			const fetchMock = vi.fn(async () => new Response("{}", { status }));
			vi.stubGlobal("fetch", fetchMock);
			const queryClient = new QueryClient();
			queryClient.setQueryData(["private"], "campaign notes");
			renderRail(undefined, queryClient);
			fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
			return { fetchMock, queryClient };
		}

		it("signs out, drops cached data and goes to sign-in", async () => {
			const { fetchMock, queryClient } = answerSignOut(200);

			expect(await screen.findByText("Sign-in page")).toBeInTheDocument();
			expect(fetchMock).toHaveBeenCalledWith("/api/auth/sign-out", {
				method: "POST",
			});
			expect(queryClient.getQueryData(["private"])).toBeUndefined();
		});

		it("says so and stays signed in when the call fails", async () => {
			const { queryClient } = answerSignOut(500);

			expect(await screen.findByRole("alert")).toHaveTextContent("500");
			expect(screen.queryByText("Sign-in page")).not.toBeInTheDocument();
			expect(queryClient.getQueryData(["private"])).toBe("campaign notes");

			fireEvent.click(screen.getByRole("button", { name: "Close" }));
			expect(screen.queryByRole("alert")).not.toBeInTheDocument();
		});
	});
});
