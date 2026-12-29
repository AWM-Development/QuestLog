import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Chip } from "./Chip.js";

describe("Chip", () => {
	it("renders children", () => {
		render(<Chip variant="tag">combat</Chip>);
		expect(screen.getByText("combat")).toBeInTheDocument();
	});

	it("entity variant with entityType=npc applies npc background color", () => {
		render(
			<Chip variant="entity" entityType="npc">
				Guard
			</Chip>,
		);
		const chip = screen.getByText("Guard");
		expect(chip).toHaveStyle({ backgroundColor: "var(--ent-npc-bg)" });
	});

	it("entity variant with entityType=faction applies faction background", () => {
		render(
			<Chip variant="entity" entityType="faction">
				Guild
			</Chip>,
		);
		expect(screen.getByText("Guild")).toHaveStyle({
			backgroundColor: "var(--ent-faction-bg)",
		});
	});

	it("tag variant applies chipBase sizing", () => {
		render(<Chip variant="tag">stealth</Chip>);
		const chip = screen.getByText("stealth");
		expect(chip).toHaveStyle({ borderRadius: "var(--r-sm)" });
	});

	it("badge variant applies accent-muted background", () => {
		render(<Chip variant="badge">Fantasy</Chip>);
		const chip = screen.getByText("Fantasy");
		expect(chip).toHaveStyle({ backgroundColor: "var(--accent-muted)" });
	});

	it("pill variant applies pill border-radius", () => {
		render(<Chip variant="pill">Active</Chip>);
		const chip = screen.getByText("Active");
		expect(chip).toHaveStyle({ borderRadius: "var(--r-pill)" });
	});

	it("source variant renders a button for interactive chips", () => {
		render(
			<Chip variant="source" sourceType="document" as="button">
				Doc
			</Chip>,
		);
		const chip = screen.getByRole("button", { name: "Doc" });
		expect(chip).toHaveStyle({
			backgroundColor: "var(--ent-npc-bg)",
			borderRadius: "var(--r-pill)",
		});
	});

	it.each([
		["success", "var(--status-success-muted)", "var(--status-success)"],
		["error", "var(--status-error-muted)", "var(--status-error)"],
		["warning", "var(--status-warning-muted)", "var(--status-warning)"],
		["info", "var(--accent-muted)", "var(--status-info)"],
	] as const)(
		"%s variant is a pill in its status colour",
		(variant, bg, fg) => {
			render(<Chip variant={variant}>{variant}</Chip>);
			const chip = screen.getByText(variant);
			expect(chip.style.backgroundColor).toBe(bg);
			expect(chip.style.color).toBe(fg);
			expect(chip).toHaveStyle({ borderRadius: "var(--r-pill)" });
		},
	);
});
