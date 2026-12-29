import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { ChromeHeader } from "./ChromeHeader.js";

function setup() {
	render(
		<MemoryRouter initialEntries={["/log"]}>
			<ChromeHeader />
		</MemoryRouter>,
	);
}

describe("ChromeHeader", () => {
	it("marks only the current page with aria-current", () => {
		setup();

		expect(screen.getByRole("link", { name: "Log" })).toHaveAttribute(
			"aria-current",
			"page",
		);
		for (const name of ["Trends", "Board"]) {
			expect(screen.getByRole("link", { name })).not.toHaveAttribute(
				"aria-current",
			);
		}
	});

	it("brightens a link while the pointer is over it", () => {
		setup();
		const link = screen.getByRole("link", { name: "Trends" });
		const idle = link.style.color;

		fireEvent.mouseEnter(link);
		expect(link.style.color).toBe("var(--text-primary)");
		fireEvent.mouseLeave(link);
		expect(link.style.color).toBe(idle);
	});
});
