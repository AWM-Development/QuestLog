import { useQuery } from "@tanstack/react-query";
import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch, onSignedIn } from "../../lib/api-fetch.js";
import { TrpcTestProvider } from "../../test-utils.js";
import { RequireSignIn, SignInPage } from "./index.js";
import { safeReturnPath } from "./return-path.js";

type Answer = () => Response | Promise<Response>;

function json(body: unknown, status = 200, headers?: HeadersInit) {
	return new Response(JSON.stringify(body), { status, headers });
}

/** An API that answers each address from `answers`, and 404 otherwise. */
function fakeApi(answers: Record<string, Answer>) {
	const fetchMock = vi.fn(
		async (input: string | URL | Request, _init?: RequestInit) =>
			(await answers[String(input)]?.()) ?? json({}, 404),
	);
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
}

const signedIn: Answer = () => json({ signedIn: true });
const signedOut: Answer = () => json({ signedIn: false });
const accepted: Answer = () => json({ signedIn: true });

function renderSite(initialEntry: string, page = <p>Private page</p>) {
	// Not the data router: navigating one fails under jsdom's AbortSignal.
	return render(
		<TrpcTestProvider>
			<MemoryRouter initialEntries={[initialEntry]}>
				<Routes>
					<Route path="/sign-in" element={<SignInPage />} />
					<Route path="/" element={<p>Home page</p>} />
					<Route
						path="/campaign/:id/sources"
						element={<RequireSignIn>{page}</RequireSignIn>}
					/>
				</Routes>
			</MemoryRouter>
		</TrpcTestProvider>,
	);
}

function submitPassphrase() {
	fireEvent.change(screen.getByLabelText("Passphrase"), {
		target: { value: crypto.randomUUID() },
	});
	fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("RequireSignIn", () => {
	it("shows nothing private until the session check answers", () => {
		fakeApi({ "/api/auth/session": () => new Promise<Response>(() => {}) });

		renderSite("/campaign/1/sources");

		expect(screen.queryByText("Private page")).not.toBeInTheDocument();
		expect(screen.getByRole("status")).toHaveTextContent("Checking");
	});

	it("sends a signed-out visitor to sign-in and back to the wanted page", async () => {
		let session = signedOut;
		fakeApi({
			"/api/auth/session": () => session(),
			"/api/auth/sign-in": () => {
				session = signedIn;
				return accepted();
			},
		});
		renderSite("/campaign/1/sources");

		await screen.findByRole("heading", { name: "Sign in to QuestLog" });
		expect(screen.queryByText("Private page")).not.toBeInTheDocument();
		submitPassphrase();

		expect(await screen.findByText("Private page")).toBeInTheDocument();
	});

	it("shows a failed session check with a retry, not the sign-in page", async () => {
		let session: Answer = () => json({}, 500);
		fakeApi({ "/api/auth/session": () => session() });
		renderSite("/campaign/1/sources");

		expect(await screen.findByRole("alert")).toHaveTextContent("500");
		expect(screen.queryByLabelText("Passphrase")).not.toBeInTheDocument();

		session = signedIn;
		fireEvent.click(screen.getByRole("button", { name: "Retry" }));

		expect(await screen.findByText("Private page")).toBeInTheDocument();
	});

	it("asks over the open page when a session ends, keeping what was typed", async () => {
		let expired = false;
		let loads = 0;
		fakeApi({
			"/api/auth/session": signedIn,
			"/api/auth/sign-in": () => {
				expired = false;
				return accepted();
			},
			"/api/data": () => {
				loads += 1;
				return expired ? json({}, 401) : json({ name: "Ashfall" });
			},
		});

		function Page() {
			const query = useQuery({
				queryKey: ["data"],
				queryFn: async () => {
					const response = await apiFetch("/api/data");
					if (!response.ok) throw new Error("failed");
					return ((await response.json()) as { name: string }).name;
				},
			});
			return (
				<>
					<input aria-label="Notes" />
					<button type="button" onClick={() => void query.refetch()}>
						Reload
					</button>
					<p>{query.isError ? "load failed" : query.data}</p>
				</>
			);
		}

		renderSite("/campaign/1/sources", <Page />);
		await screen.findByText("Ashfall");
		fireEvent.change(screen.getByLabelText("Notes"), {
			target: { value: "the party fled north" },
		});

		expired = true;
		fireEvent.click(screen.getByRole("button", { name: "Reload" }));
		await screen.findByRole("dialog");
		await screen.findByText("load failed");
		expect(screen.getByLabelText("Notes")).toHaveValue("the party fled north");

		const loadsBeforeSignIn = loads;
		const onBack = vi.fn();
		const stop = onSignedIn(onBack);
		submitPassphrase();

		await screen.findByText("Ashfall");
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		expect(loads).toBeGreaterThan(loadsBeforeSignIn);
		expect(screen.getByLabelText("Notes")).toHaveValue("the party fled north");
		expect(onBack).toHaveBeenCalledOnce();
		stop();
	});

	it("shows the same form when a request outside the query cache gets 401", async () => {
		fakeApi({
			"/api/auth/session": signedIn,
			"/api/upload": () => json({}, 401),
		});
		renderSite("/campaign/1/sources");
		await screen.findByText("Private page");

		await act(async () => {
			await apiFetch("/api/upload", { method: "POST" });
		});

		expect(screen.getByRole("dialog")).toBeInTheDocument();
		expect(screen.getByLabelText("Passphrase")).toBeInTheDocument();
	});
});

describe("SignInPage", () => {
	it.each([
		"https://example.com/",
		"//example.com/",
		"/\\example.com/",
		"/\t/example.com/",
		"campaigns",
		"/.\\\\example.com",
		"/.\\/example.com",
		"//",
		"///",
		"/\\",
		"//[",
		"//:80",
		"//%",
		"//example.com:99999",
	])("does not follow %j after signing in", async (next) => {
		fakeApi({ "/api/auth/sign-in": accepted });
		renderSite(`/sign-in?next=${encodeURIComponent(next)}`);

		submitPassphrase();

		expect(await screen.findByText("Home page")).toBeInTheDocument();
		expect(safeReturnPath(next)).toBe("/");
	});

	it("keeps a path on this site, with its query and fragment", () => {
		expect(safeReturnPath("/campaign/1/sources?a=b#c")).toBe(
			"/campaign/1/sources?a=b#c",
		);
		expect(safeReturnPath(null)).toBe("/");
	});

	it.each([
		[() => json({}, 401), "That passphrase is wrong."],
		[
			() => json({}, 429, { "retry-after": "61" }),
			"Too many attempts. Try again in 2 minutes.",
		],
		[() => json({}, 500), "status 500"],
		[() => Promise.reject(new TypeError("offline")), "Couldn't reach"],
	] as const)("says why sign-in failed (%#)", async (answer, message) => {
		fakeApi({ "/api/auth/sign-in": answer });
		renderSite("/sign-in");

		submitPassphrase();

		await waitFor(() => {
			expect(screen.getByRole("alert")).toHaveTextContent(message);
		});
	});
});
