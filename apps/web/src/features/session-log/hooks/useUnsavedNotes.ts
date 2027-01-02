import { useSyncExternalStore } from "react";
import { isFailingUnseen, subscribeToSavers } from "../session-saver.js";

/** Whether a failing save has no open editor to report it. */
export function useUnsavedNotes(): boolean {
	return useSyncExternalStore(subscribeToSavers, isFailingUnseen);
}
