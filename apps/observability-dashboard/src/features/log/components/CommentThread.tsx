import { trpc } from "@/lib/trpc.js";
import { Button } from "@questlog/ui/buttons/Button.js";
import { Chip } from "@questlog/ui/buttons/Chip.js";
import { Textarea } from "@questlog/ui/inputs/Textarea.js";
import { type CSSProperties, useState } from "react";
import type { LogComment } from "../utils/types.js";

interface CommentThreadProps {
	ticketId: string;
}

const errorLine: CSSProperties = {
	marginTop: "var(--space-1)",
	fontSize: "0.75rem",
	color: "var(--status-error)",
};

/**
 * Comment thread for one Log entry — existing comments (author chip +
 * timestamp + body) plus an add-comment form, per the mockup
 * (`Docs/mockups/observability-dashboard/log.html`). Alex-authored only for
 * v1 (T-059's `author` is hardcoded server-side).
 */
export function CommentThread({ ticketId }: CommentThreadProps) {
	const [body, setBody] = useState("");
	const utils = trpc.useUtils();
	const { data, isError: listFailed } = trpc.comment.list.useQuery({
		ticketId,
	});
	const addComment = trpc.comment.add.useMutation({
		onSuccess: () => utils.comment.list.invalidate({ ticketId }),
	});
	const comments = (data ?? []) as LogComment[];

	function handleAdd() {
		const trimmed = body.trim();
		if (!trimmed || addComment.isPending) return;
		addComment.mutate(
			{ ticketId, body: trimmed },
			{ onSuccess: () => setBody("") },
		);
	}

	return (
		<div
			style={{
				marginTop: "var(--space-3)",
				paddingTop: "var(--space-3)",
				borderTop: "0.5px solid var(--border-subtle)",
			}}
		>
			<div
				style={{
					display: "flex",
					flexDirection: "column",
					gap: "var(--space-2-5)",
					marginBottom: "var(--space-2-5)",
				}}
			>
				{comments.map((comment) => (
					<div
						style={{ display: "flex", gap: "var(--space-2-5)" }}
						key={comment.id}
					>
						<Chip
							variant={comment.author === "alex" ? "badge" : "tag"}
							style={{
								flexShrink: 0,
								height: "fit-content",
								...(comment.author === "alex"
									? {}
									: { backgroundColor: "var(--bg-focal)" }),
							}}
						>
							{comment.author}
						</Chip>
						<div>
							<div style={{ fontSize: "0.75rem" }}>{comment.body}</div>
							<div
								style={{
									marginTop: "var(--space-0-5)",
									fontSize: "10px",
									color: "var(--text-secondary)",
								}}
							>
								{new Date(comment.createdAt)
									.toISOString()
									.slice(0, 16)
									.replace("T", " ")}
							</div>
						</div>
					</div>
				))}
			</div>
			{listFailed && (
				<div style={errorLine} role="alert">
					Couldn't load comments.
				</div>
			)}
			<div style={{ display: "flex", gap: "var(--space-2)" }}>
				<Textarea
					placeholder="Add a comment…"
					value={body}
					onChange={(e) => setBody(e.target.value)}
					background="var(--bg-void)"
					style={{ flex: 1, minWidth: 0 }}
				/>
				<Button
					variant="secondary"
					size="sm"
					style={{ alignSelf: "flex-end" }}
					onClick={handleAdd}
					disabled={addComment.isPending}
				>
					Add Comment
				</Button>
			</div>
			{addComment.isError && (
				<div style={errorLine} role="alert">
					Couldn't add the comment. Your text is still here — try again.
				</div>
			)}
		</div>
	);
}
