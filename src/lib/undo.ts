/** One undoable action. The thunks redo or undo its effect, including any request to the server. */
export type Entry = { label: string; undo: () => Promise<void>; redo: () => Promise<void> };

/** `past` ends with the newest action. `future` holds undone actions, the next one to redo first. */
export type History<E = Entry> = { past: readonly E[]; future: readonly E[] };

export const CAP = 100;

export function emptyHistory<E = Entry>(): History<E> {
	return { past: [], future: [] };
}

/** Adds a new action. It drops anything undone, since that branch can no longer be redone, and keeps the newest CAP. */
export function record<E>(h: History<E>, entry: E): History<E> {
	return { past: [...h.past, entry].slice(-CAP), future: [] };
}

export type Step<E> = { entry: E; history: History<E> };

/** The action to undo, and the history once it is undone. */
export function undo<E>(h: History<E>): Step<E> | null {
	if (h.past.length === 0) return null;
	const entry = h.past[h.past.length - 1];
	return { entry, history: { past: h.past.slice(0, -1), future: [entry, ...h.future] } };
}

/** The action to redo, and the history once it is redone. */
export function redo<E>(h: History<E>): Step<E> | null {
	if (h.future.length === 0) return null;
	const [entry, ...future] = h.future;
	return { entry, history: { past: [...h.past, entry], future } };
}
