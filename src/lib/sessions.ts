/** A session's day starts at this local hour, so a run that crosses midnight stays on one date. */
export const DAY_STARTS_HOUR = 4;

/**
 * The session a recording belongs to: its local calendar date as `YYYY-MM-DD`, where the hours
 * before 4 am count toward the day before. Migration 0005 computes the same date in SQL.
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

/** A session's name is its date written out: "Thursday, July 9, 2026". */
export function sessionName(date: string): string {
	return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

export const sessionUrl = (date: string) => `/sessions/${date}`;

/** A video's editor. File names are unique in a library, so the name is the key. */
export const videoUrl = (fileName: string, clipId?: number) => `/videos/${encodeURIComponent(fileName)}${clipId ? `?clip=${clipId}` : ''}`;
