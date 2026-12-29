import { stateDetail, stateHeadline, stateMessage } from "../styles.js";

interface StateMessageProps {
	headline: string;
	detail?: string;
	/** Announces the message as an alert; empty and loading states leave it off. */
	error?: boolean;
}

/** A centred block that stands in for content: empty, loading or failed. */
export function StateMessage({ headline, detail, error }: StateMessageProps) {
	return (
		<div style={stateMessage} role={error ? "alert" : undefined}>
			<div style={stateHeadline}>{headline}</div>
			{detail && <div style={stateDetail}>{detail}</div>}
		</div>
	);
}
