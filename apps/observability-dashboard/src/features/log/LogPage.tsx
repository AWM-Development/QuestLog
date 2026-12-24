import { trpc } from "@/lib/trpc.js";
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
		<div className="page-body">
			<LogFilterBar filter={filter} onFilterChange={setFilter} />
			{isError && !feedData ? (
				<div className="empty-state" role="alert">
					<div className="headline">Couldn't load the log</div>
					<div className="sub">
						The run reports request failed. Reload the page to try again.
					</div>
				</div>
			) : isLoading ? (
				<div className="empty-state">
					<div className="headline">Loading runs…</div>
				</div>
			) : filteredReports.length === 0 ? (
				<div className="empty-state">
					<div className="headline">Nothing here yet.</div>
					<div className="sub">
						No runs match this filter, or the pipeline hasn't produced any
						reports yet.
					</div>
				</div>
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
