import { onSignedIn } from "@/lib/api-fetch.js";
import type { SessionUpdateInput } from "@questlog/shared";

const DEBOUNCE_MS = 2000;
const FIRST_RETRY_MS = 2000;
const MAX_RETRY_MS = 60_000;
const SAVE_TIMEOUT_MS = 30_000;

// The server refuses a send numbered below one it took from this page load.
// Kept here, not on a saver: savers are dropped and made again.
const WRITER_ID = crypto.randomUUID();
let lastNumber = 0;

export type SaveState =
	| { kind: "idle" }
	| { kind: "pending" }
	| { kind: "saving" }
	| { kind: "saved"; at: Date }
	| { kind: "error"; message: string };

export type SaveFn = (
	sessionId: string,
	contentJson: string,
	signal: AbortSignal,
	version: NonNullable<SessionUpdateInput["contentVersion"]>,
) => Promise<void>;

const IDLE: SaveState = { kind: "idle" };
const OTHER_FAILING: SaveState = {
	kind: "error",
	message: "Another session isn't saved yet — retrying...",
};

/**
 * One session's unsaved text. `draft` is the newest text not yet confirmed
 * saved; `queued` is the text due to be sent once the save in flight is over.
 * `lastSaved` is `null` while what the server holds is unsure.
 */
type Saver = {
	sessionId: string;
	saveFn: SaveFn;
	state: SaveState;
	draft: string | null;
	queued: string | null;
	lastSaved: string | null;
	inFlight: boolean;
	/** From a failed save until the next one that lands. */
	failing: boolean;
	debounce: ReturnType<typeof setTimeout> | null;
	retry: ReturnType<typeof setTimeout> | null;
	retryDelay: number;
	stopListening: () => void;
};

// Outside React, so unsaved text outlives the editor it was typed in.
const savers = new Map<string, Saver>();
const subscribers = new Set<{ sessionId: string; notify: () => void }>();
// Apart from subscribers, so that watching doesn't count as an open editor.
const watchers = new Set<() => void>();

function notifyWatchers() {
	for (const notify of watchers) notify();
}

function askBeforeLeaving(event: BeforeUnloadEvent) {
	event.preventDefault();
	event.returnValue = "";
}

// Here, not in a component: the text outlives every layout, sign-out included.
function syncLeaveWarning() {
	const unsaved = [...savers.values()].some((saver) => saver.draft !== null);
	const method = unsaved ? "addEventListener" : "removeEventListener";
	window[method]("beforeunload", askBeforeLeaving);
}

function emit() {
	syncLeaveWarning();
	for (const { notify } of subscribers) notify();
	notifyWatchers();
}

function setState(saver: Saver, state: SaveState) {
	saver.state = state;
	emit();
}

function clearTimers(saver: Saver) {
	if (saver.debounce) clearTimeout(saver.debounce);
	if (saver.retry) clearTimeout(saver.retry);
	saver.debounce = null;
	saver.retry = null;
}

function discard(saver: Saver) {
	clearTimers(saver);
	saver.stopListening();
	savers.delete(saver.sessionId);
}

function discardIfDone(saver: Saver) {
	if (saver.draft !== null || saver.inFlight) return;
	if (savers.get(saver.sessionId) !== saver) return;
	for (const { sessionId } of subscribers) {
		if (sessionId === saver.sessionId) return;
	}
	discard(saver);
}

function getSaver(sessionId: string, saveFn: SaveFn): Saver {
	const existing = savers.get(sessionId);
	if (existing) {
		existing.saveFn = saveFn;
		return existing;
	}
	const saver: Saver = {
		sessionId,
		saveFn,
		state: IDLE,
		draft: null,
		queued: null,
		lastSaved: null,
		inFlight: false,
		failing: false,
		debounce: null,
		retry: null,
		retryDelay: FIRST_RETRY_MS,
		stopListening: onSignedIn(() => flushSave(sessionId)),
	};
	savers.set(sessionId, saver);
	return saver;
}

/** Rejects after 30 seconds, whether or not `saveFn` heeds the signal. */
async function sendWithTimeout(saver: Saver, text: string) {
	const controller = new AbortController();
	const { signal } = controller;
	const timedOut = new Promise<never>((_, reject) => {
		signal.addEventListener("abort", () => reject(signal.reason));
	});
	const timeout = setTimeout(() => controller.abort(), SAVE_TIMEOUT_MS);
	try {
		const version = { writer: WRITER_ID, number: ++lastNumber };
		await Promise.race([
			saver.saveFn(saver.sessionId, text, signal, version),
			timedOut,
		]);
	} finally {
		clearTimeout(timeout);
	}
}

/** One save in flight at a time, so an older one can't land after a newer one. */
async function sendNext(saver: Saver): Promise<void> {
	if (saver.inFlight) return;
	const text = saver.queued;
	if (text === null) return;
	saver.queued = null;
	if (text === saver.lastSaved) return;

	saver.inFlight = true;
	saver.lastSaved = null;
	setState(saver, { kind: "saving" });
	try {
		await sendWithTimeout(saver, text);
	} catch {
		saver.inFlight = false;
		saver.failing = true;
		const { draft } = saver;
		if (draft === null || saver.debounce || saver.queued !== null) {
			setState(saver, { kind: "pending" });
			void sendNext(saver);
			return;
		}
		saver.retry = setTimeout(() => {
			saver.retry = null;
			saver.queued = saver.draft;
			void sendNext(saver);
		}, saver.retryDelay);
		saver.retryDelay = Math.min(saver.retryDelay * 2, MAX_RETRY_MS);
		setState(saver, { kind: "error", message: "Save failed — retrying..." });
		return;
	}
	saver.inFlight = false;
	saver.failing = false;
	saver.lastSaved = text;
	saver.retryDelay = FIRST_RETRY_MS;
	if (saver.draft === text) {
		saver.draft = null;
		clearTimers(saver);
	}
	setState(
		saver,
		saver.draft === null
			? { kind: "saved", at: new Date() }
			: { kind: "pending" },
	);
	await sendNext(saver);
	discardIfDone(saver);
}

/** Sends the unsaved text without waiting for the debounce or a retry. */
export function flushSave(sessionId: string) {
	const saver = savers.get(sessionId);
	if (!saver || saver.draft === null) return;
	clearTimers(saver);
	saver.queued = saver.draft;
	setState(saver, { kind: "saving" });
	void sendNext(saver);
}

export function scheduleSave(
	sessionId: string,
	contentJson: string,
	saveFn: SaveFn,
) {
	const saver = getSaver(sessionId, saveFn);

	if (contentJson === saver.lastSaved) {
		// Anything still unsent is older than this.
		saver.queued = null;
		if (saver.draft === null) return;
		saver.draft = null;
		saver.failing = false;
		clearTimers(saver);
		setState(saver, { kind: "saved", at: new Date() });
		return;
	}

	// Text already waiting its turn must not go out stale.
	if (saver.queued !== null) saver.queued = contentJson;
	saver.draft = contentJson;
	clearTimers(saver);
	saver.debounce = setTimeout(() => {
		saver.debounce = null;
		saver.queued = contentJson;
		void sendNext(saver);
	}, DEBOUNCE_MS);
	setState(saver, { kind: "pending" });
}

/** A newly mounted editor's `saveFn` replaces the one the saver holds. */
export function adoptSaveFn(sessionId: string, saveFn: SaveFn) {
	const saver = savers.get(sessionId);
	if (saver) saver.saveFn = saveFn;
}

/** Hears of every session's changes, and keeps `sessionId`'s saver alive. */
export function subscribeToSaver(sessionId: string, notify: () => void) {
	const subscriber = { sessionId, notify };
	subscribers.add(subscriber);
	notifyWatchers();
	return () => {
		subscribers.delete(subscriber);
		const saver = savers.get(sessionId);
		if (saver) discardIfDone(saver);
		notifyWatchers();
	};
}

/** Hears of every saver and every editor opening or closing. */
export function subscribeToSavers(notify: () => void) {
	watchers.add(notify);
	return () => {
		watchers.delete(notify);
	};
}

/** A save is failing and no editor, of any session, is open to say so. */
export function isFailingUnseen(): boolean {
	if (subscribers.size > 0) return false;
	return [...savers.values()].some((saver) => saver.failing);
}

export function getSaveState(sessionId: string): SaveState {
	const own = savers.get(sessionId);
	if (own?.state.kind === "error") return own.state;
	for (const saver of savers.values()) {
		if (saver !== own && saver.failing) return OTHER_FAILING;
	}
	return own?.state ?? IDLE;
}

export function getUnsavedText(sessionId: string): string | undefined {
	return savers.get(sessionId)?.draft ?? undefined;
}

/** For tests: forgets every saver and whatever it had yet to send. */
export function resetSessionSavers() {
	for (const saver of savers.values()) {
		saver.draft = null;
		saver.queued = null;
		discard(saver);
	}
	syncLeaveWarning();
}
