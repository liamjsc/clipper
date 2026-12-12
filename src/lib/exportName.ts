import { formatClock } from './timecode.ts';
import type { TagLike } from './tags.ts';

export function slug(text: string): string {
	return text
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

/** `<date>-<name>`, or just the date while the name is still the default. */
export function exportFolder(game: { date: string; name: string }): string {
	const name = slug(game.name);
	return !name || game.name === game.date ? game.date : `${game.date}-${name}`;
}

function tagSlug(t: TagLike): string {
	const head = t.action === 'score' && t.points ? `score${t.points}` : t.action;
	return t.playerName ? `${head}-${slug(t.playerName)}` : head;
}

/** `<clip index>-<mm-ss>-<tags>.mp4`, with the index padded to the clip count and the time on the game clock. */
export function exportFileName(index: number, total: number, gameClockS: number, tags: readonly TagLike[]): string {
	const n = String(index).padStart(Math.max(2, String(total).length), '0');
	const clock = formatClock(gameClockS).replaceAll(':', '-');
	const tagPart = tags.map(tagSlug).join('_');
	return `${[n, clock, tagPart].filter(Boolean).join('-')}.mp4`;
}
