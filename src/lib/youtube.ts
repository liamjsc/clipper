import { YOUTUBE_PRIVACY, type YouTubePrivacy } from './domain.ts';
import type { Settings } from './settings.ts';

/**
 * How far YouTube is set up, as the browser may see it. `unavailable`: there is no settings file
 * to keep the secrets in. Only the channel's title ever leaves the server.
 */
export type YouTubeState = { kind: 'unavailable' } | { kind: 'unconfigured' } | { kind: 'configured' } | { kind: 'connected'; channel: string };

export function youtubeState(file: string | null, settings: Settings): YouTubeState {
	const y = settings.youtube;
	if (!file) return { kind: 'unavailable' };
	if (!y) return { kind: 'unconfigured' };
	if (!y.refreshToken) return { kind: 'configured' };
	return { kind: 'connected', channel: y.channelTitle ?? 'your channel' };
}

/** What an upload asks YouTube for. */
export type VideoMeta = { title: string; description: string; privacy: YouTubePrivacy };

/** The videos.insert body. Category 17 is Sports. */
export function videoResource(meta: VideoMeta) {
	return {
		snippet: { title: meta.title, description: meta.description, categoryId: '17' },
		status: { privacyStatus: meta.privacy, selfDeclaredMadeForKids: false }
	};
}

const TITLE_MAX = 100;
const DESCRIPTION_MAX_BYTES = 5000;

/** Reads an upload's title, description, and privacy from a request body, within YouTube's limits. */
export function parseUpload(input: unknown): VideoMeta | { error: string } {
	const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
	const title = typeof o.title === 'string' ? o.title.trim() : '';
	const description = typeof o.description === 'string' ? o.description.trim() : '';
	if (!title) return { error: 'The video needs a title' };
	if ([...title].length > TITLE_MAX) return { error: `YouTube titles are at most ${TITLE_MAX} characters` };
	if (new TextEncoder().encode(description).length > DESCRIPTION_MAX_BYTES) return { error: 'YouTube descriptions are at most 5,000 bytes' };
	if (/[<>]/.test(title + description)) return { error: 'YouTube refuses < and > in titles and descriptions' };
	if (!YOUTUBE_PRIVACY.includes(o.privacy as YouTubePrivacy)) return { error: `Privacy is ${YOUTUBE_PRIVACY.join(', ')}` };
	return { title, description, privacy: o.privacy as YouTubePrivacy };
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

/** The description an upload starts with: the sessions the reel's clips come from, in order, and who is tagged in them. */
export function uploadDescription(o: { sessions: readonly string[]; players: readonly string[] }): string {
	const sessions = new Intl.ListFormat('en', { type: 'conjunction' }).format([...new Set(o.sessions)]);
	const players = [...new Set(o.players)].sort(byName);
	return [sessions && `Highlights from ${sessions}.`, players.length > 0 && `Players: ${players.join(', ')}`].filter(Boolean).join('\n\n');
}

/** The next byte to send after a resumable upload's `Range: bytes=0-<last>` answer. No header means none arrived. */
export function nextByte(range: string | null): number {
	const m = range?.match(/^bytes=0-(\d+)$/);
	return m ? Number(m[1]) + 1 : 0;
}

/** A video's address on YouTube. */
export const youtubeUrl = (id: string) => `https://youtu.be/${id}`;
