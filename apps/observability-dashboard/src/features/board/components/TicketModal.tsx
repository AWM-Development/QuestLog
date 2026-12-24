import type { TicketCard } from "@questlog/shared";
import { useEffect, useRef } from "react";
import { BOARD_COLUMNS, extractDependencyChips } from "../utils/columns.js";
import { ChipView } from "./DependencyChips.js";
import { priorityClass, tierClass } from "./TicketCardView.js";

export function TicketModal({
	card,
	onClose,
}: {
	card: TicketCard;
	onClose: () => void;
}) {
	const chips = extractDependencyChips(card);
	const columnName =
		BOARD_COLUMNS.find((c) => c.status === card.status)?.name ?? card.status;
	const dialogRef = useRef<HTMLDialogElement>(null);
	const closeRef = useRef<HTMLButtonElement>(null);

	// showModal() is what gives Escape-to-close and keeps focus in the dialog.
	useEffect(() => {
		const dialog = dialogRef.current;
		if (dialog && !dialog.open) dialog.showModal();
		closeRef.current?.focus();
	}, []);

	// close() restores focus to the card that opened the dialog; its `close`
	// event then calls onClose.
	const close = () => dialogRef.current?.close();
	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: backdrop click is a pointer convenience; keyboard users close with Escape or the × button
		<dialog
			ref={dialogRef}
			className="modal-backdrop"
			data-testid="modal-backdrop"
			aria-modal="true"
			aria-label={card.title}
			onClose={onClose}
			onClick={(e) => {
				if (e.target === e.currentTarget) close();
			}}
		>
			<div className="modal">
				<div className="modal-head">
					<div>
						<div className="id-row">
							<span className="card-id">{card.id}</span>
							{card.complexityTier && (
								<span className={tierClass(card.complexityTier)}>
									{card.complexityTier}
								</span>
							)}
							{card.priority && (
								<span className={priorityClass(card.priority)}>
									{card.priority}
								</span>
							)}
						</div>
						<h2>{card.title}</h2>
					</div>
					<button
						ref={closeRef}
						type="button"
						className="modal-close"
						aria-label="Close"
						onClick={close}
					>
						<svg
							width="16"
							height="16"
							viewBox="0 0 16 16"
							fill="none"
							stroke="currentColor"
							strokeWidth="1.5"
							strokeLinecap="round"
							aria-hidden="true"
						>
							<path d="M3 3l10 10M13 3L3 13" />
						</svg>
					</button>
				</div>
				<div className="modal-row">
					<div className="field">
						<div className="k">Column</div>
						<div className="v">{columnName}</div>
					</div>
				</div>
				{card.branch && (
					<div className="modal-row">
						<div className="field">
							<div className="k">Branch</div>
							<div className="v mono-v">{card.branch}</div>
						</div>
					</div>
				)}
				{chips.length > 0 && (
					<div className="modal-section">
						<div className="k">Dependencies</div>
						<div className="modal-chip-row">
							{chips.map((c) => (
								<ChipView key={`${c.kind}-${c.label}`} chip={c} />
							))}
						</div>
					</div>
				)}
				{card.scopeExcerpt && (
					<div className="modal-section">
						<div className="k">Scope</div>
						<div className="v">{card.scopeExcerpt}</div>
					</div>
				)}
			</div>
		</dialog>
	);
}
