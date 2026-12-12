import { firstName } from './clips.ts';
import type { Facts } from './facts.ts';

/** "1 clip", "3 clips". */
export function count(n: number, word: string): string {
	return `${n} ${n === 1 ? word : `${word}s`}`;
}

/** "Dan 3 · Andrew 2 · 2 untagged": tags per player, most first, then the untagged clips. */
export function tallyLine(facts: Facts, players = 4): string {
	const parts = facts.players.slice(0, players).map((p) => `${firstName(p.label)} ${p.count}`);
	if (facts.players.length > players) parts.push(`+${facts.players.length - players}`);
	if (facts.untagged) parts.push(`${facts.untagged} untagged`);
	return parts.join(' · ');
}

type Timed = { id: number; durationS: number };

/**
 * `n` moments spread evenly over a session's videos laid end to end, each as a video and a time
 * in it, for a strip of thumbnails. Only `videos` with a picture to show should be passed.
 */
export function spreadMoments<V extends Timed>(videos: readonly V[], n: number): { video: V; seconds: number }[] {
	const total = videos.reduce((t, v) => t + v.durationS, 0);
	if (total <= 0) return [];
	return Array.from({ length: n }, (_, i) => {
		let t = ((i + 0.5) / n) * total;
		for (const video of videos) {
			if (t < video.durationS) return { video, seconds: t };
			t -= video.durationS;
		}
		const video = videos[videos.length - 1];
		return { video, seconds: video.durationS };
	});
}

/** Where each clip sits in its video, as fractions of the video's length. */
export function clipSpans(video: { durationS: number }, clips: readonly { id: number; inS: number; outS: number; tags: readonly unknown[] }[]) {
	return clips.map((c) => ({
		id: c.id,
		left: c.inS / video.durationS,
		width: (c.outS - c.inS) / video.durationS,
		tagged: c.tags.length > 0
	}));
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
