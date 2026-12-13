/** "1 clip", "3 clips". */
export function count(n: number, word: string): string {
	return `${n} ${n === 1 ? word : `${word}s`}`;
}

/** How many tints the Videos page cycles through, `--day-0` to `--day-4` in `app.css`. */
export const DAY_TINTS = 5;

/**
 * The tint each session's rows share, by id: the session's place in date order counted from the
 * oldest, modulo `DAY_TINTS`. Neighbouring sessions never share a tint, a second run on one day
 * included, and a newer session never changes an older one's.
 */
export function sessionTints(sessions: readonly { id: number; date: string }[]): Map<number, number> {
	const ordered = [...sessions].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
	return new Map(ordered.map((s, i) => [s.id, i % DAY_TINTS]));
}
