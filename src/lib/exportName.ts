import { clipActions, clipPlayers, playerNames, type NameTag, type PlayerNames } from './clips.ts';
import { formatClock } from './timecode.ts';

export function slug(text: string): string {
	return text
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

/** `<date>-<name>` for a session someone named, or just `<date>` for one still named after its date. */
export function exportFolder(session: { date: string; name: string | null }): string {
	const name = slug(session.name ?? '');
	return name ? `${session.date}-${name}` : session.date;
}

/**
 * `<clip index>-<mm-ss>-<players>-<actions>.mp4`, with the index padded to the clip count, the time
 * on the session clock, and the clip's players and actions (`clipName` without its "Clip <n>")
 * slugged, with "to" for the arrow: `03-04-23-linh-to-john-assist-score.mp4`.
 */
export function exportFileName(index: number, total: number, sessionClockS: number, tags: readonly NameTag[], names: PlayerNames = playerNames(tags)): string {
	const n = String(index).padStart(Math.max(2, String(total).length), '0');
	const clock = formatClock(sessionClockS).replaceAll(':', '-');
	const text = slug(`${clipPlayers(tags, names).replaceAll('→', 'to')} ${clipActions(tags)}`);
	return `${[n, clock, text].filter(Boolean).join('-')}.mp4`;
}
