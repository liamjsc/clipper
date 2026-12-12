export const SESSION_GAP_MS = 3 * 60 * 60 * 1000;

export type Dated = { sessionId: number; recordedAt: string };

/** The session whose nearest source was recorded within SESSION_GAP_MS of this one, if any. */
export function pickSession(recordedAt: string, known: readonly Dated[]): number | null {
	const t = Date.parse(recordedAt);
	let best: number | null = null;
	let bestGap = Infinity;
	for (const k of known) {
		const gap = Math.abs(Date.parse(k.recordedAt) - t);
		if (gap <= SESSION_GAP_MS && gap < bestGap) {
			best = k.sessionId;
			bestGap = gap;
		}
	}
	return best;
}

/** Local calendar date of an instant, as `YYYY-MM-DD`. */
export function localDate(iso: string): string {
	const d = new Date(iso);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * A new session's name, from the local weekday and time of day it starts: "Thursday night run"
 * from 6 pm, "Sunday morning run" before noon, "Friday afternoon run" otherwise. Migration 0003
 * builds the same names in SQL.
 */
export function sessionName(startsAt: string): string {
	const d = new Date(startsAt);
	const hour = d.getHours();
	const part = hour >= 18 ? 'night' : hour < 12 ? 'morning' : 'afternoon';
	return `${WEEKDAYS[d.getDay()]} ${part} run`;
}
