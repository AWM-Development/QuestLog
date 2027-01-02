import { useEffect, useSyncExternalStore } from "react";
import {
	hasUnsavedText,
	isFailingUnseen,
	subscribeToSavers,
} from "../session-saver.js";

function askBeforeLeaving(event: BeforeUnloadEvent) {
	event.preventDefault();
	event.returnValue = "";
}

/**
 * Makes the browser ask before leaving while any session text is unsaved.
 * Returns whether a failing save has no open editor to report it.
 */
export function useUnsavedNotes(): boolean {
	const unsaved = useSyncExternalStore(subscribeToSavers, hasUnsavedText);
	const failingUnseen = useSyncExternalStore(
		subscribeToSavers,
		isFailingUnseen,
	);

	useEffect(() => {
		if (!unsaved) return;
		window.addEventListener("beforeunload", askBeforeLeaving);
		return () => window.removeEventListener("beforeunload", askBeforeLeaving);
	}, [unsaved]);

	return failingUnseen;
}
