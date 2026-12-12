import { page } from '$app/state';

/**
 * The three Library directions Liam is choosing between (plan 2026-12-12-ui-directions). Each
 * lives in `src/lib/directions/<key>/`. Once he picks one, the other two and this switcher go.
 */
export const DIRECTIONS = { a: 'Cards', b: 'Feed', c: 'Table' } as const;
export type Direction = keyof typeof DIRECTIONS;

const KEY = 'clipper-ui';
const isDirection = (v: unknown): v is Direction => typeof v === 'string' && v in DIRECTIONS;

let saved = $state<Direction>('a');

/** `?ui=` when the URL has it, else the direction last chosen in this browser, else A. */
export function direction(): Direction {
	const asked = page.url.searchParams.get('ui');
	return isDirection(asked) ? asked : saved;
}

/** Run from the layout in the browser: reads the saved direction and saves any `?ui=`. */
export function syncDirection(): void {
	const asked = page.url.searchParams.get('ui');
	if (isDirection(asked)) {
		saved = asked;
		localStorage.setItem(KEY, asked);
		return;
	}
	const stored = localStorage.getItem(KEY);
	if (isDirection(stored)) saved = stored;
}
