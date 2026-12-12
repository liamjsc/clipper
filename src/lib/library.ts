/** "1 clip", "3 clips". */
export function count(n: number, word: string): string {
	return `${n} ${n === 1 ? word : `${word}s`}`;
}

/** How many tints the Library cycles through, `--day-0` to `--day-4` in `app.css`. */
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
