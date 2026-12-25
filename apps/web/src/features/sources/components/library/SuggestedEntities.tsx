/**
 * Stub for the Suggested Entities section.
 * Real implementation deferred to Milestone 5 (Entity Graph).
 */
export function SuggestedEntities() {
	return (
		<div>
			<h2
				style={{
					fontFamily: "var(--font-display)",
					fontSize: "1rem",
					fontWeight: 600,
					color: "var(--text-secondary)",
					marginBottom: "var(--space-2)",
				}}
			>
				Suggested entities
			</h2>
			<p style={{ fontSize: "0.8125rem", color: "var(--text-secondary)" }}>
				Characters, places and factions found in your sources.
			</p>
			<p
				style={{
					fontSize: "0.8125rem",
					color: "var(--text-secondary)",
					fontStyle: "italic",
					marginTop: "var(--space-3)",
				}}
			>
				Suggestions aren't available on this page yet.
			</p>
		</div>
	);
}
