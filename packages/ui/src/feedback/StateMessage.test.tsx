import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StateMessage } from "./StateMessage.js";

describe("StateMessage", () => {
	it("renders a headline and detail without an alert role", () => {
		render(<StateMessage headline="Nothing here yet." detail="No runs." />);

		expect(screen.getByText("Nothing here yet.")).toBeInTheDocument();
		expect(screen.getByText("No runs.")).toBeInTheDocument();
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});

	it("has the alert role for an error", () => {
		render(<StateMessage error headline="Couldn't load" />);

		expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load");
	});
});
