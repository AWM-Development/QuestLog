import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import {
	type SaveFn,
	type SaveState,
	adoptSaveFn,
	flushSave as flushSaver,
	getSaveState,
	getUnsavedText,
	scheduleSave as scheduleSaver,
	subscribeToSaver,
} from "../session-saver.js";

export type { SaveState };

/** An editor's view of its session's saver. */
export function useSessionAutoSave(
	sessionId: string | undefined,
	saveFn: SaveFn,
) {
	const saveFnRef = useRef(saveFn);
	saveFnRef.current = saveFn;

	const subscribe = useCallback(
		(notify: () => void) =>
			sessionId ? subscribeToSaver(sessionId, notify) : () => {},
		[sessionId],
	);
	const saveState = useSyncExternalStore(subscribe, () =>
		getSaveState(sessionId ?? ""),
	);
	const unsavedText = useSyncExternalStore(subscribe, () =>
		getUnsavedText(sessionId ?? ""),
	);

	const scheduleSave = useCallback(
		(contentJson: string) => {
			if (sessionId) {
				scheduleSaver(sessionId, contentJson, saveFnRef.current);
			}
		},
		[sessionId],
	);

	const flushSave = useCallback(() => {
		if (sessionId) flushSaver(sessionId);
	}, [sessionId]);

	useEffect(() => {
		if (!sessionId) return;
		adoptSaveFn(sessionId, saveFnRef.current);
		return () => flushSaver(sessionId);
	}, [sessionId]);

	return { saveState, scheduleSave, flushSave, unsavedText };
}
