/** "1 clip", "3 clips". */
export function count(n: number, word: string): string {
	return `${n} ${n === 1 ? word : `${word}s`}`;
}

/** How many tints the Library cycles through, `--day-0` to `--day-4` in `app.css`. */
export const DAY_TINTS = 5;

/**
 * The tint each session's rows share, by date: the date's place among all the dates counted from
 * the oldest, modulo `DAY_TINTS`. Neighbouring sessions never share a tint, and a newer session
 * never changes an older one's.
 */
export function dayTints(dates: readonly string[]): Map<string, number> {
	return new Map([...new Set(dates)].sort().map((date, i) => [date, i % DAY_TINTS]));
}

/** What the table's filter chips select. Players and actions narrow together; untagged stands alone. */
export type ClipFilter = { players: ReadonlySet<number>; actions: ReadonlySet<number>; untagged: boolean };

export const NO_FILTER: ClipFilter = { players: new Set(), actions: new Set(), untagged: false };

export const filtering = (f: ClipFilter) => f.untagged || f.players.size > 0 || f.actions.size > 0;

/**
 * The clips a filter keeps. With players or actions chosen, a clip stays when one of its tags has
 * a chosen player (if any are chosen) and a chosen action (if any are chosen).
 */
export function matchClips<C extends { tags: readonly { playerId: number | null; actionId: number }[] }>(clips: readonly C[], f: ClipFilter): C[] {
	if (f.untagged) return clips.filter((c) => c.tags.length === 0);
	if (!filtering(f)) return [...clips];
	return clips.filter((c) =>
		c.tags.some((t) => (f.players.size === 0 || (t.playerId !== null && f.players.has(t.playerId))) && (f.actions.size === 0 || f.actions.has(t.actionId)))
	);
}
