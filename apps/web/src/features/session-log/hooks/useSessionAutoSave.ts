import { onSignedIn } from "@/lib/api-fetch.js";
import { useCallback, useEffect, useRef, useState } from "react";

const DEBOUNCE_MS = 2000;
const FIRST_RETRY_MS = 2000;
const MAX_RETRY_MS = 60_000;

export type SaveState =
	| { kind: "idle" }
	| { kind: "pending" }
	| { kind: "saving" }
	| { kind: "saved"; at: Date }
	| { kind: "error"; message: string };

type SaveFn = (contentJson: string) => Promise<void>;

/** One `saveFn` and the text it is known to hold: `null` while that is unsure. */
type Target = { saveFn: SaveFn; lastSaved: string | null };

type Save = { target: Target; text: string };

/**
 * Saves one text at a time, in the order it became due, so an older save can't
 * land after a newer one. `draft` is the newest text not yet confirmed saved;
 * `queue` holds what is due to be sent, at most one text per target.
 */
export function useSessionAutoSave(saveFn: SaveFn) {
	const [saveState, setSaveState] = useState<SaveState>({ kind: "idle" });
	const targetRef = useRef<Target | null>(null);
	const draftRef = useRef<Save | null>(null);
	const queueRef = useRef<Save[]>([]);
	const inFlightRef = useRef(false);
	const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const retryDelayRef = useRef(FIRST_RETRY_MS);
	const mountedRef = useRef(true);

	const clearTimers = useCallback(() => {
		if (debounceRef.current) clearTimeout(debounceRef.current);
		if (retryRef.current) clearTimeout(retryRef.current);
		debounceRef.current = null;
		retryRef.current = null;
	}, []);

	// Keeps draining after unmount: whatever is queued was already due.
	const sendNext = useCallback(
		async function sendNext() {
			if (inFlightRef.current) return;
			const save = queueRef.current.shift();
			if (!save) return;
			const { target, text } = save;
			if (text === target.lastSaved) {
				void sendNext();
				return;
			}
			inFlightRef.current = true;
			target.lastSaved = null;
			setSaveState({ kind: "saving" });
			try {
				await target.saveFn(text);
			} catch {
				inFlightRef.current = false;
				const draft = draftRef.current;
				const retry =
					mountedRef.current &&
					draft?.target === target &&
					!debounceRef.current &&
					queueRef.current.length === 0;
				if (!retry) {
					setSaveState({ kind: "pending" });
					void sendNext();
					return;
				}
				setSaveState({ kind: "error", message: "Save failed — retrying..." });
				retryRef.current = setTimeout(() => {
					retryRef.current = null;
					queueRef.current.push(draft);
					void sendNext();
				}, retryDelayRef.current);
				retryDelayRef.current = Math.min(
					retryDelayRef.current * 2,
					MAX_RETRY_MS,
				);
				return;
			}
			inFlightRef.current = false;
			target.lastSaved = text;
			retryDelayRef.current = FIRST_RETRY_MS;
			const draft = draftRef.current;
			if (draft?.target === target && draft.text === text) {
				draftRef.current = null;
				clearTimers();
			}
			setSaveState(
				draftRef.current
					? { kind: "pending" }
					: { kind: "saved", at: new Date() },
			);
			void sendNext();
		},
		[clearTimers],
	);

	const enqueue = useCallback((save: Save) => {
		const queue = queueRef.current;
		const waiting = queue.findIndex((s) => s.target === save.target);
		if (waiting === -1) queue.push(save);
		else queue[waiting] = save;
	}, []);

	/** Sends the unsaved text without waiting for the debounce or a retry. */
	const flushSave = useCallback(() => {
		const draft = draftRef.current;
		if (!draft) return;
		clearTimers();
		enqueue(draft);
		setSaveState({ kind: "saving" });
		void sendNext();
	}, [clearTimers, enqueue, sendNext]);

	const scheduleSave = useCallback(
		(contentJson: string) => {
			let target = targetRef.current;
			if (target?.saveFn !== saveFn) {
				// The last session's unsaved text gets one more try, ahead of this one.
				flushSave();
				target = { saveFn, lastSaved: null };
				targetRef.current = target;
				retryDelayRef.current = FIRST_RETRY_MS;
			}
			const save = { target, text: contentJson };
			const waiting = queueRef.current.findIndex((s) => s.target === target);

			if (contentJson === target.lastSaved) {
				// Anything still unsent is older than this.
				if (waiting !== -1) queueRef.current.splice(waiting, 1);
				if (draftRef.current?.target !== target) return;
				draftRef.current = null;
				clearTimers();
				setSaveState({ kind: "saved", at: new Date() });
				return;
			}

			// Text already waiting its turn must not go out stale.
			if (waiting !== -1) queueRef.current[waiting] = save;
			draftRef.current = save;
			clearTimers();
			setSaveState({ kind: "pending" });
			debounceRef.current = setTimeout(() => {
				debounceRef.current = null;
				enqueue(save);
				void sendNext();
			}, DEBOUNCE_MS);
		},
		[saveFn, flushSave, clearTimers, enqueue, sendNext],
	);

	useEffect(() => {
		mountedRef.current = true;
		const stopListening = onSignedIn(flushSave);
		return () => {
			mountedRef.current = false;
			stopListening();
			clearTimers();
		};
	}, [flushSave, clearTimers]);

	return { saveState, scheduleSave, flushSave };
}
