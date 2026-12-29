import { trpc } from "@/lib/trpc.js";
import { StateMessage } from "@questlog/ui/feedback/StateMessage.js";
import { useState } from "react";
import { LogEntry } from "./components/LogEntry.js";
import { type LogFilter, LogFilterBar } from "./components/LogFilterBar.js";
import type { LogReport, LogRun } from "./utils/types.js";

/** The most `ListReportsInput` accepts in one request. */
const FEED_LIMIT = 100;

/** Log route (`/log`) — reverse-chronological ticket-run feed, per `Docs/mockups/observability-dashboard/log.html`. See IMPLEMENTATION_NOTES.md § T-058 for why this joins `observability.feed` and `observability.trends` client-side by `ticketId` instead of changing either endpoint's shape. */
export function LogPage() {
	const [filter, setFilter] = useState<LogFilter>("all");

	const {
		data: feedData,
		isLoading,
		isError,
	} = trpc.observability.feed.useQuery({ limit: FEED_LIMIT });
	const { data: trendsData } = trpc.observability.trends.useQuery({
		includeEmptyRuns: false,
	});

	const reports = (feedData ?? []) as LogReport[];
	const runs = (trendsData ?? []) as LogRun[];
	const runByTicketId = new Map(runs.map((r) => [r.ticketId, r]));

	const filteredReports = reports.filter(
		(r) => filter === "all" || r.reportType === filter,
	);

	return (
		<div
			style={{
				maxWidth: "1180px",
				margin: "0 auto",
				padding: "var(--space-6)",
			}}
		>
			<LogFilterBar filter={filter} onFilterChange={setFilter} />
			{isError && !feedData ? (
				<StateMessage
					error
					headline="Couldn't load the log"
					detail="The run reports request failed. Reload the page to try again."
				/>
			) : isLoading ? (
				<StateMessage headline="Loading runs…" />
			) : filteredReports.length === 0 ? (
				<StateMessage
					headline="Nothing here yet."
					detail="No runs match this filter, or the pipeline hasn't produced any reports yet."
				/>
			) : (
				filteredReports.map((report) => (
					<LogEntry
						key={report.ticketId}
						report={report}
						run={runByTicketId.get(report.ticketId)}
					/>
				))
			)}
		</div>
	);
}
