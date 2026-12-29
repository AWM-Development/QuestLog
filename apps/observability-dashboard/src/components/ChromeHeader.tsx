import { type CSSProperties, useState } from "react";
import { NavLink } from "react-router";

const header: CSSProperties = {
	background: "var(--bg-surface)",
	borderBottom: "0.5px solid var(--border)",
	padding: "var(--space-4) var(--space-6)",
	display: "flex",
	alignItems: "center",
	justifyContent: "space-between",
};

const title: CSSProperties = {
	fontFamily: "var(--font-display)",
	fontWeight: 600,
	fontSize: "17px",
	color: "var(--text-primary)",
};

const subtitle: CSSProperties = {
	display: "block",
	marginTop: "var(--space-0-5)",
	fontFamily: "var(--font-body)",
	fontSize: "11px",
	fontWeight: 400,
	color: "var(--text-secondary)",
};

const nav: CSSProperties = {
	display: "flex",
	gap: "var(--space-1)",
	background: "var(--bg-elevated)",
	border: "0.5px solid var(--border)",
	borderRadius: "var(--r-md)",
	padding: "3px",
};

const navLink: CSSProperties = {
	padding: "var(--space-1-5) var(--space-3-5)",
	borderRadius: "var(--r-sm)",
	fontSize: "0.875rem",
	fontWeight: 500,
	transition: "all 0.15s",
};

function NavItem({ to, label }: { to: string; label: string }) {
	const [hovered, setHovered] = useState(false);

	return (
		<NavLink
			to={to}
			end={to === "/"}
			style={({ isActive }) => ({
				...navLink,
				color: isActive
					? "var(--accent)"
					: hovered
						? "var(--text-primary)"
						: "var(--text-secondary)",
				backgroundColor: isActive ? "var(--accent-muted)" : "transparent",
			})}
			onMouseEnter={() => setHovered(true)}
			onMouseLeave={() => setHovered(false)}
		>
			{label}
		</NavLink>
	);
}

/**
 * Top chrome shared by Trends (this ticket) and Log (T-058) — built now
 * since Trends ships first, per T-057's Scope. Top-nav, not the main app's
 * rail+panel grid: this is a standalone tool, not a screen inside the RPG
 * app (Docs/mockups/observability-dashboard/NOTES.md's "Design-system
 * reuse" section).
 */
export function ChromeHeader() {
	return (
		<header style={header}>
			<div style={title}>
				QuestLog Pipeline Observatory
				<span style={subtitle}>Trends · Log · Board</span>
			</div>
			<nav style={nav}>
				<NavItem to="/" label="Trends" />
				<NavItem to="/log" label="Log" />
				<NavItem to="/board" label="Board" />
			</nav>
		</header>
	);
}
