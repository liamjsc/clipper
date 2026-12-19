import { chipLabel, clipName, clipNumbers, clipTitle, playerNames, sortClips, type NameTag } from './clips.ts';
import type { Crop } from './crop.ts';
import type { Missing, ProxyStatus } from './domain.ts';
import { orderSources, type SourceLike } from './sources.ts';

/** Tags counted for one player or one action. */
export type Tally = { id: number; label: string; count: number };

/** What a set of clips adds up to. A session's facts are the sum of its videos' facts. */
export type Facts = {
	clips: number;
	untagged: number;
	markedS: number;
	/** Most tags first. Tags with no player count toward no one. */
	players: Tally[];
	/** Most tags first. */
	actions: Tally[];
};

export type FactTag = NameTag & { id: number; clipId: number; actionId: number; points?: number | null };
export type FactClip = { inS: number; outS: number; tags: readonly FactTag[] };

function sorted(counts: Map<number, Tally>): Tally[] {
	return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function add(counts: Map<number, Tally>, id: number, label: string, count: number) {
	const t = counts.get(id);
	if (t) t.count += count;
	else counts.set(id, { id, label, count });
}

export function clipFacts(clips: readonly FactClip[]): Facts {
	const players = new Map<number, Tally>();
	const actions = new Map<number, Tally>();
	let markedS = 0;
	for (const c of clips) {
		markedS += c.outS - c.inS;
		for (const t of c.tags) {
			add(actions, t.actionId, t.actionLabel, 1);
			if (t.playerId !== null && t.playerName !== null) add(players, t.playerId, t.playerName, 1);
		}
	}
	return {
		clips: clips.length,
		untagged: clips.filter((c) => c.tags.length === 0).length,
		markedS: Math.round(markedS * 1000) / 1000,
		players: sorted(players),
		actions: sorted(actions)
	};
}

export function sumFacts(parts: readonly Facts[]): Facts {
	const players = new Map<number, Tally>();
	const actions = new Map<number, Tally>();
	let markedS = 0;
	for (const f of parts) {
		markedS += f.markedS;
		for (const t of f.players) add(players, t.id, t.label, t.count);
		for (const t of f.actions) add(actions, t.id, t.label, t.count);
	}
	return {
		clips: parts.reduce((n, f) => n + f.clips, 0),
		untagged: parts.reduce((n, f) => n + f.untagged, 0),
		markedS: Math.round(markedS * 1000) / 1000,
		players: sorted(players),
		actions: sorted(actions)
	};
}

/**
 * What a video's row says: its proxy's progress while its file is on this disk, `offline` when the
 * file is not on this disk (`gone`), and `missing` when its folder or file was removed from Footage.
 */
export type VideoState = 'ready' | 'queued' | 'encoding' | 'failed' | 'offline' | 'missing';
export const VIDEO_STATES: readonly VideoState[] = ['ready', 'queued', 'encoding', 'failed', 'offline', 'missing'];

const BY_PROXY: Record<ProxyStatus, VideoState> = { ready: 'ready', pending: 'queued', running: 'encoding', failed: 'failed' };
const BY_MISSING: Record<Missing, VideoState> = { gone: 'offline', removed: 'missing' };

type FileState = { missing: Missing | null; proxyStatus: ProxyStatus };

export function videoState(s: FileState): VideoState {
	return s.missing ? BY_MISSING[s.missing] : BY_PROXY[s.proxyStatus];
}

/** Whether the editor and the Clips page play a video from its proxy. An offline video still plays. */
export function playable(s: FileState): boolean {
	return s.proxyStatus === 'ready' && s.missing !== 'removed';
}

/** What a video that is not on this disk says when you point at it. */
export const OFFLINE_HINT = 'Put the file back anywhere under raw/ and it reconnects on the next scan.';

/**
 * A clip as the Library lists it. `n` is its number in its video. `name` is its one-line name,
 * `title` its players or "Clip <n>", and `chips` a label per tag (`clipName`, `clipTitle`, `chipLabel`).
 */
export type ClipLine = { id: number; n: number; name: string; title: string; chips: string[]; sourceId: number; inS: number; outS: number; crop: Crop | null; tags: FactTag[] };

export type VideoSource = SourceLike & { sessionId: number; missing: Missing | null; proxyStatus: ProxyStatus };
export type Video<S extends VideoSource> = S & { state: VideoState; playable: boolean; facts: Facts; clips: ClipLine[] };

export type SessionGroup<R, S extends VideoSource> = R & {
	videos: Video<S>[];
	facts: Facts;
	durationS: number;
	states: Record<VideoState, number>;
};

type ClipRow = { id: number; sessionId: number; sourceId: number; inS: number; outS: number; crop: Crop | null };

/**
 * Sessions newest first, each with its videos in recording order, every video's clips and facts,
 * and the session's facts summed from its videos.
 */
export function groupSessions<R extends { id: number; date: string }, S extends VideoSource>(
	sessions: readonly R[],
	sources: readonly S[],
	clips: readonly ClipRow[],
	tags: readonly FactTag[]
): SessionGroup<R, S>[] {
	const tagsOf = new Map<number, FactTag[]>();
	for (const t of [...tags].sort((a, b) => a.id - b.id)) tagsOf.set(t.clipId, [...(tagsOf.get(t.clipId) ?? []), t]);
	return [...sessions]
		.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
		.map((session) => {
			const ordered = orderSources(sources.filter((s) => s.sessionId === session.id));
			const inOrder = sortClips(
				clips.filter((c) => c.sessionId === session.id),
				ordered.map((s) => s.id)
			);
			const names = playerNames(inOrder.flatMap((c) => tagsOf.get(c.id) ?? []));
			const numbers = clipNumbers(inOrder);
			const lines: ClipLine[] = inOrder.map((c) => {
				const n = numbers.get(c.id)!;
				const tags = tagsOf.get(c.id) ?? [];
				const chips = tags.map((t) => chipLabel(t, names));
				return { id: c.id, n, name: clipName(tags, n, names), title: clipTitle(tags, n, names), chips, sourceId: c.sourceId, inS: c.inS, outS: c.outS, crop: c.crop, tags };
			});
			const videos = ordered.map((s) => {
				const own = lines.filter((c) => c.sourceId === s.id);
				return { ...s, state: videoState(s), playable: playable(s), facts: clipFacts(own), clips: own };
			});
			const states = Object.fromEntries(VIDEO_STATES.map((k) => [k, videos.filter((v) => v.state === k).length])) as Record<VideoState, number>;
			return {
				...session,
				videos,
				facts: sumFacts(videos.map((v) => v.facts)),
				durationS: videos.reduce((t, v) => t + v.durationS, 0),
				states
			};
		});
}
