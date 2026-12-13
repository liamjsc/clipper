/** A session's day starts at this local hour, so a run that crosses midnight stays on one date. */
export const DAY_STARTS_HOUR = 4;

/**
 * The day a recording belongs to: its local calendar date as `YYYY-MM-DD`, where the hours before
 * 4 am count toward the day before. Migration 0005 computes the same date in SQL.
 */
export function sessionDate(recordedAt: string): string {
	const d = new Date(recordedAt);
	const back = d.getHours() < DAY_STARTS_HOUR ? 1 : 0;
	return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - back)).toISOString().slice(0, 10);
}

/** True for a real `YYYY-MM-DD` date. */
export function isSessionDate(value: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	return new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
}

/** A date written out: "Thursday, July 9, 2026". */
export function dateName(date: string): string {
	return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

/** A date short: "Fri Dec 11". */
export function shortDate(date: string): string {
	return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).replaceAll(',', '');
}

/** A session as a filter chip names it: its short date, and its gym when it has one. "Fri Dec 11 · Magnuson Rec Center". */
export function sessionLabel(session: { date: string; gym: string | null }): string {
	return session.gym ? `${shortDate(session.date)} · ${session.gym}` : shortDate(session.date);
}

/** A session's name: the one someone typed, or else its date written out, which follows the date when it changes. */
export function sessionName(session: { name: string | null; date: string }): string {
	return session.name ?? dateName(session.date);
}

/** What a typed name stores: null for an empty name or the date's own, so the name keeps following the date. */
export function typedName(typed: string, date: string): string | null {
	const name = typed.trim();
	return name === '' || name === dateName(date) ? null : name;
}

export const sessionUrl = (id: number) => `/sessions/${id}`;

/** A video's editor. File names are unique in a library, so the name is the key. */
export const videoUrl = (fileName: string, clipId?: number) => `/videos/${encodeURIComponent(fileName)}${clipId ? `?clip=${clipId}` : ''}`;
