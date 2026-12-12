export const GAME_GAP_MS = 3 * 60 * 60 * 1000;

export type Dated = { gameId: number; recordedAt: string };

/** The game whose nearest source was recorded within GAME_GAP_MS of this one, if any. */
export function pickGame(recordedAt: string, known: readonly Dated[]): number | null {
	const t = Date.parse(recordedAt);
	let best: number | null = null;
	let bestGap = Infinity;
	for (const k of known) {
		const gap = Math.abs(Date.parse(k.recordedAt) - t);
		if (gap <= GAME_GAP_MS && gap < bestGap) {
			best = k.gameId;
			bestGap = gap;
		}
	}
	return best;
}

/** Local calendar date of a recording instant. */
export function gameDate(recordedAt: string): string {
	const d = new Date(recordedAt);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
