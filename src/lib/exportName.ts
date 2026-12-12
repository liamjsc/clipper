import { localDate } from './sessions.ts';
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

/** `<local date>-<name>`, or just the date when the name has no letters or digits. */
export function exportFolder(session: { startsAt: string; name: string }): string {
	const date = localDate(session.startsAt);
	const name = slug(session.name);
	return name ? `${date}-${name}` : date;
}

function tagSlug(t: TagLike): string {
	const head = `${slug(t.actionLabel)}${t.points ?? ''}`;
	return t.playerName ? `${head}-${slug(t.playerName)}` : head;
}

/** `<clip index>-<mm-ss>-<tags>.mp4`, with the index padded to the clip count and the time on the session clock. */
export function exportFileName(index: number, total: number, sessionClockS: number, tags: readonly TagLike[]): string {
	const n = String(index).padStart(Math.max(2, String(total).length), '0');
	const clock = formatClock(sessionClockS).replaceAll(':', '-');
	const tagPart = tags.map(tagSlug).join('_');
	return `${[n, clock, tagPart].filter(Boolean).join('-')}.mp4`;
}
