import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import css from "../../../index.css?raw";

vi.mock("@/lib/trpc.js", () => ({
	trpc: { board: { list: { useQuery: vi.fn() } } },
	createTRPCClient: vi.fn(() => ({})),
}));

import { trpc } from "@/lib/trpc.js";
import { BoardPage } from "./BoardPage.js";

const mockList = trpc.board.list.useQuery as ReturnType<typeof vi.fn>;

const base = {
	priority: "P1",
	complexityTier: "M",
	blockedOn: null,
	gatedOn: null,
	branch: null,
	scopeExcerpt: null,
};

const FIXTURE = [
	{
		...base,
		id: "G-900",
		title: "Gated one",
		status: "gated",
		path: "a",
		gatedOn: "G-900",
	},
	{
		...base,
		id: "T-010",
		title: "Backlog one",
		status: "backlog",
		path: "b",
		blockedOn: "T-001",
	},
	{
		...base,
		id: "T-020",
		title: "Queue one",
		status: "queue",
		path: "c",
		priority: "P0",
		complexityTier: "S",
		scopeExcerpt: "Short scope preview…",
		branch: "feat/x/t-020-queue-one",
		blockedOn: "T-001, T-002, T-003 — all of them",
		gatedOn: "G-043",
	},
	{
		...base,
		id: "T-030",
		title: "Running one",
		status: "in-progress",
		path: "d",
	},
	{
		...base,
		id: "T-040",
		title: "Done one",
		status: "done",
		path: "e",
		complexityTier: "L",
	},
];

// jsdom has no modal dialog support; this covers the part the tests observe.
const showModal = vi.fn(function (this: HTMLDialogElement) {
	this.setAttribute("open", "");
});
HTMLDialogElement.prototype.showModal = showModal;
const closeDialog = vi.fn(function (this: HTMLDialogElement) {
	this.removeAttribute("open");
	this.dispatchEvent(new Event("close"));
});
HTMLDialogElement.prototype.close = closeDialog;

function column(name: string) {
	return screen.getByTestId(`column-${name}`);
}

describe("BoardPage", () => {
	beforeEach(() => {
		mockList.mockReset();
		showModal.mockClear();
		closeDialog.mockClear();
	});

	it("places each ticket in its status column, with chips only where the data has them", () => {
		mockList.mockReturnValue({
			data: FIXTURE,
			isLoading: false,
			isError: false,
		});
		render(<BoardPage />);

		expect(within(column("gated")).getByText("Gated one")).toBeInTheDocument();
		expect(
			within(column("backlog")).getByText("Backlog one"),
		).toBeInTheDocument();
		expect(within(column("queue")).getByText("Queue one")).toBeInTheDocument();
		expect(
			within(column("in-progress")).getByText("Running one"),
		).toBeInTheDocument();
		expect(within(column("done")).getByText("Done one")).toBeInTheDocument();

		expect(within(column("in-progress")).queryByTestId("chip-row")).toBeNull();
		expect(within(column("done")).queryByTestId("chip-row")).toBeNull();
		expect(within(column("backlog")).getByText("T-001")).toBeInTheDocument();
	});

	it("caps visible chips at 2 and shows a +N overflow chip", () => {
		mockList.mockReturnValue({
			data: FIXTURE,
			isLoading: false,
			isError: false,
		});
		render(<BoardPage />);
		const q = column("queue");
		expect(within(q).getByText("T-001")).toBeInTheDocument();
		expect(within(q).getByText("T-002")).toBeInTheDocument();
		expect(within(q).queryByText("T-003")).toBeNull();
		expect(within(q).getByText("+2")).toBeInTheDocument();
	});

	it("renders the plain empty state in an empty column", () => {
		mockList.mockReturnValue({
			data: FIXTURE,
			isLoading: false,
			isError: false,
		});
		render(<BoardPage />);
		expect(
			within(column("blocked")).getByText("Nothing blocked"),
		).toBeInTheDocument();
	});

	it("sizes every column from the one fixed-width .column rule", () => {
		mockList.mockReturnValue({
			data: FIXTURE,
			isLoading: false,
			isError: false,
		});
		render(<BoardPage />);
		const cols = screen.getAllByTestId(/^column-/);
		expect(cols).toHaveLength(6);
		for (const c of cols) {
			expect(c).toHaveClass("column");
			expect(c.getAttribute("style")).toBeNull();
		}
		const rule = css.match(/^\.column \{([^}]*)\}/m)?.[1];
		expect(rule).toContain("flex: 0 0 240px;");
		expect(rule).toContain("width: 240px;");
	});

	it("keeps showing a loaded board when a background refetch fails", () => {
		mockList.mockReturnValue({
			data: FIXTURE,
			isLoading: false,
			isError: true,
		});
		render(<BoardPage />);
		expect(screen.getByText("Queue one")).toBeInTheDocument();
		expect(screen.queryByText("Couldn't load the board")).toBeNull();
	});

	it.each([
		["the × button", () => screen.getByRole("button", { name: "Close" })],
		["a backdrop click", () => screen.getByTestId("modal-backdrop")],
	])("closes through the dialog's close() on %s", (_label, target) => {
		mockList.mockReturnValue({
			data: FIXTURE,
			isLoading: false,
			isError: false,
		});
		render(<BoardPage />);
		fireEvent.click(screen.getByText("Queue one"));

		// close() is what hands focus back to the card; unmounting does not.
		fireEvent.click(target());
		expect(closeDialog).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("stays open on a click inside the modal", () => {
		mockList.mockReturnValue({
			data: FIXTURE,
			isLoading: false,
			isError: false,
		});
		render(<BoardPage />);
		fireEvent.click(screen.getByText("Queue one"));

		const modal = screen.getByRole("dialog");
		fireEvent.click(within(modal).getByText("feat/x/t-020-queue-one"));
		fireEvent.click(modal.querySelector(".modal") as HTMLElement);
		expect(screen.getByRole("dialog")).toBeInTheDocument();
	});

	it("opens the details as a modal dialog with focus inside it", () => {
		mockList.mockReturnValue({
			data: FIXTURE,
			isLoading: false,
			isError: false,
		});
		render(<BoardPage />);
		fireEvent.click(screen.getByText("Queue one"));

		expect(showModal).toHaveBeenCalledTimes(1);
		expect(screen.getByRole("dialog")).toContainElement(
			document.activeElement as HTMLElement,
		);
	});

	it("closes the modal when the dialog closes itself (Escape)", () => {
		mockList.mockReturnValue({
			data: FIXTURE,
			isLoading: false,
			isError: false,
		});
		render(<BoardPage />);
		fireEvent.click(screen.getByText("Queue one"));

		// Escape on a modal dialog closes it natively, then fires `close`.
		fireEvent(screen.getByRole("dialog"), new Event("close"));
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("renders skeletons while loading", () => {
		mockList.mockReturnValue({
			data: undefined,
			isLoading: true,
			isError: false,
		});
		render(<BoardPage />);
		expect(screen.getAllByTestId("skeleton-card").length).toBeGreaterThan(0);
	});

	it("renders the error panel, not a crash, when board.list errors, and retry refetches", () => {
		const refetch = vi.fn();
		mockList.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			refetch,
		});
		render(<BoardPage />);
		expect(screen.getByText("Couldn't load the board")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Retry" }));
		expect(refetch).toHaveBeenCalled();
	});

	it("opens a details modal with full untruncated data and closes via × or backdrop", () => {
		mockList.mockReturnValue({
			data: FIXTURE,
			isLoading: false,
			isError: false,
		});
		render(<BoardPage />);
		fireEvent.click(screen.getByText("Queue one"));

		const modal = screen.getByRole("dialog");
		expect(within(modal).getByText("Queue one")).toBeInTheDocument();
		expect(
			within(modal).getByText("feat/x/t-020-queue-one"),
		).toBeInTheDocument();
		expect(within(modal).getByText("Short scope preview…")).toBeInTheDocument();
		expect(within(modal).getByText("Queue")).toBeInTheDocument();
		expect(within(modal).getByText("T-003")).toBeInTheDocument(); // overflow chip untruncated
		expect(within(modal).getByText("G-043")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "Close" }));
		expect(screen.queryByRole("dialog")).toBeNull();

		fireEvent.click(screen.getByText("Queue one"));
		fireEvent.click(screen.getByTestId("modal-backdrop"));
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
