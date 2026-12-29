import type { ComplexityTier } from "@questlog/shared";
import { Chip } from "@questlog/ui/buttons/Chip.js";
import { Card } from "@questlog/ui/surfaces/Card.js";
import { type CSSProperties, Fragment, useState } from "react";
import { formatCost, formatTokens } from "../../trends/utils/format.js";
import { runCost, totalTokens } from "../../trends/utils/stats.js";
import { TIER_COLOR } from "../../trends/utils/tierColors.js";
import { parseReport } from "../utils/parseReport.js";
import type { LogReport, LogRun } from "../utils/types.js";
import { CommentThread } from "./CommentThread.js";

const OUTCOME_LABEL: Record<LogReport["reportType"], string> = {
	shipped: "Shipped",
	blocked: "Blocked",
	wont_fix: "Won't Fix",
};

const OUTCOME_VARIANT = {
	shipped: "success",
	blocked: "error",
	wont_fix: "warning",
} as const;

/** D is a sibling category rather than a size, so it takes the neutral tag. */
const TIER_VARIANT = {
	xs: "success",
	s: "info",
	m: "warning",
	l: "error",
	d: "tag",
} as const;

function tierStyle(tier: ComplexityTier): CSSProperties {
	return {
		borderRadius: "var(--r-sm)",
		fontFamily: "var(--font-mono)",
		color: TIER_COLOR[tier],
		...(tier === "d" ? { backgroundColor: "var(--bg-focal)" } : {}),
	};
}

const mono: CSSProperties = {
	fontFamily: "var(--font-mono)",
	fontSize: "0.75rem",
};

const VERDICT_LABEL: Record<
	NonNullable<LogReport["reviewerVerdict"]>,
	string
> = {
	PASS: "Pass",
	"PASS-WITH-NOTES": "Pass w/ Notes",
	FAIL: "Fail",
};

/** The report's collapsible heading. `index.css` hides Safari's own marker. */
function ReportToggle() {
	const [hovered, setHovered] = useState(false);

	return (
		<summary
			data-report-toggle
			style={{
				cursor: "pointer",
				listStyle: "none",
				marginTop: "var(--space-2)",
				fontSize: "0.75rem",
				color: hovered ? "var(--text-primary)" : "var(--text-secondary)",
				transition: "color 0.15s",
			}}
			onMouseEnter={() => setHovered(true)}
			onMouseLeave={() => setHovered(false)}
		>
			▾ Full report
		</summary>
	);
}

interface LogEntryProps {
	report: LogReport;
	/** Undefined when no `ticket_runs` row exists yet for this ticket (cost/tokens render as "—"). */
	run: LogRun | undefined;
}

/** One reverse-chronological Log entry, per `Docs/mockups/observability-dashboard/log.html`. A blocked entry swaps in the blocked-report shape (`parseReport`'s shared `sections` list) and opens its "Exact question for Alex" callout by default. */
export function LogEntry({ report, run }: LogEntryProps) {
	const parsed = parseReport(report.reportType, report.content);
	const isBlocked = report.reportType === "blocked";
	const cost = run
		? `${formatCost(runCost(run))} · ${formatTokens(totalTokens(run))} tok`
		: "—";

	return (
		<Card
			style={{
				padding: "var(--space-4)",
				marginBottom: "var(--space-3)",
				...(isBlocked
					? {
							borderColor: "var(--status-error)",
							backgroundColor: "var(--status-error-muted)",
						}
					: {}),
			}}
			data-outcome={report.reportType}
			data-testid={`log-entry-${report.ticketId}`}
		>
			<div
				style={{
					display: "flex",
					flexWrap: "wrap",
					alignItems: "center",
					gap: "var(--space-2-5)",
					marginBottom: "var(--space-1-5)",
				}}
			>
				<span style={{ ...mono, color: "var(--text-secondary)" }}>
					{report.ticketId}
				</span>
				<span
					style={{
						fontFamily: "var(--font-display)",
						fontSize: "17px",
						fontWeight: 600,
					}}
				>
					{parsed.title}
				</span>
				{parsed.complexityTier ? (
					<Chip
						variant={TIER_VARIANT[parsed.complexityTier]}
						style={tierStyle(parsed.complexityTier)}
					>
						{parsed.complexityTier.toUpperCase()}
					</Chip>
				) : null}
				<Chip variant={OUTCOME_VARIANT[report.reportType]}>
					{OUTCOME_LABEL[report.reportType]}
				</Chip>
				{report.reviewerVerdict ? (
					<Chip
						variant={report.reviewerVerdict === "FAIL" ? "error" : "success"}
					>
						{VERDICT_LABEL[report.reviewerVerdict]}
					</Chip>
				) : null}
				<span style={{ flex: 1 }} />
				<span style={{ ...mono, color: "var(--accent)" }}>{cost}</span>
			</div>
			<div
				style={{
					fontSize: "0.875rem",
					color: "var(--text-secondary)",
					marginBottom: "var(--space-2)",
				}}
			>
				{parsed.summary}
			</div>
			{parsed.efficiencyNotesSummary ? (
				<div
					style={{
						fontSize: "0.75rem",
						fontStyle: "italic",
						color: "var(--text-secondary)",
						paddingLeft: "var(--space-3)",
						borderLeft: "2px solid var(--border)",
					}}
				>
					"{parsed.efficiencyNotesSummary}"
				</div>
			) : null}
			<details open={isBlocked}>
				<ReportToggle />
				<div
					style={{
						marginTop: "var(--space-3)",
						paddingTop: "var(--space-3)",
						borderTop: "0.5px solid var(--border-subtle)",
						fontSize: "0.75rem",
						color: "var(--text-secondary)",
					}}
				>
					<dl
						style={{
							display: "grid",
							gridTemplateColumns: "140px 1fr",
							rowGap: "var(--space-2)",
						}}
					>
						{parsed.sections.map((section) => (
							<Fragment key={section.label}>
								<dt style={{ color: "var(--text-secondary)" }}>
									{section.label}
								</dt>
								<dd
									style={{
										margin: 0,
										whiteSpace: "pre-wrap",
										color: "var(--text-primary)",
									}}
								>
									{section.value}
								</dd>
							</Fragment>
						))}
					</dl>
					{parsed.exactQuestion !== null ? (
						<div
							style={{
								background: "var(--bg-focal)",
								borderLeft: "3px solid var(--status-error)",
								borderRadius: "0 var(--r-sm) var(--r-sm) 0",
								padding: "var(--space-3)",
								marginTop: "var(--space-2)",
							}}
							data-testid="exact-question"
						>
							<strong>Exact question for Alex:</strong> {parsed.exactQuestion}
						</div>
					) : null}
				</div>
			</details>
			<CommentThread ticketId={report.ticketId} />
		</Card>
	);
}
