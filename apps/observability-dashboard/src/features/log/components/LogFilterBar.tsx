import { Button } from "@questlog/ui/buttons/Button.js";
import { useState } from "react";

export type LogFilter = "all" | "shipped" | "blocked";

interface LogFilterBarProps {
	filter: LogFilter;
	onFilterChange: (filter: LogFilter) => void;
}

const FILTER_OPTIONS: { value: LogFilter; label: string }[] = [
	{ value: "all", label: "All Outcomes" },
	{ value: "shipped", label: "Shipped Only" },
	{ value: "blocked", label: "Blocked Only" },
];

function FilterButton({
	label,
	active,
	onClick,
}: { label: string; active: boolean; onClick: () => void }) {
	const [hovered, setHovered] = useState(false);

	return (
		<Button
			variant="secondary"
			size="sm"
			aria-pressed={active}
			onClick={onClick}
			onMouseEnter={() => setHovered(true)}
			onMouseLeave={() => setHovered(false)}
			// borderColor is always set: dropping it on a rerender would leave the
			// border in the text colour, not restore Button's `border` shorthand.
			style={{
				borderColor: active
					? "var(--accent)"
					: hovered
						? "var(--border-hover)"
						: "var(--border)",
				...(active
					? {
							color: "var(--accent)",
							backgroundColor: "var(--accent-muted)",
						}
					: {}),
			}}
		>
			{label}
		</Button>
	);
}

/** Outcome filter. `LogPage.tsx` filters the fetched reports by `reportType` before rendering them. */
export function LogFilterBar({ filter, onFilterChange }: LogFilterBarProps) {
	return (
		<div
			style={{
				display: "flex",
				flexWrap: "wrap",
				gap: "var(--space-2)",
				marginBottom: "var(--space-5)",
			}}
		>
			{FILTER_OPTIONS.map((opt) => (
				<FilterButton
					key={opt.value}
					label={opt.label}
					active={filter === opt.value}
					onClick={() => onFilterChange(opt.value)}
				/>
			))}
		</div>
	);
}
