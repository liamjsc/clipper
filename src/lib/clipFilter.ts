import type { Crop } from './crop.ts';
import type { VideoState } from './facts.ts';
import type { SpriteIndex } from './ffmpeg.ts';
import { matchClips } from './reels.ts';

/** A clip's tag as the Clips page filters and shows it. */
export type CardTag = { playerId: number | null; playerName: string | null; actionKey: string; actionLabel: string };

/** A clip as the Clips page shows it, one card each. */
export type ClipCard = {
	id: number;
	/** Its number in its video (`clipNumbers`). */
	n: number;
	/** Its one-line name (`clipName`), which text search reads. */
	name: string;
	/** Its players, or "Clip <n>" (`clipTitle`). */
	title: string;
	sessionId: number;
	/** The session's date, `YYYY-MM-DD`. */
	sessionDate: string;
	/** Its place in its session's clip order, from 0. */
	order: number;
	sourceId: number;
	fileName: string;
	fps: number;
	sourceDurationS: number;
	inS: number;
	outS: number;
	/** Its framing in reels, which the card marks with its zoom. */
	crop: Crop | null;
	/** Null until the video's proxy is ready. */
	sprite: SpriteIndex | null;
	state: VideoState;
	/** Whether the card plays its clip from the video's proxy, which an offline video still has. */
	playable: boolean;
	tags: CardTag[];
};

/** What the Clips page shows. Each empty list means all of that kind, and `text` must match every word it holds. */
export type ClipQuery = { sessionIds: number[]; playerIds: number[]; actionKeys: string[]; videoIds: number[]; text: string };

export const NO_QUERY: ClipQuery = { sessionIds: [], playerIds: [], actionKeys: [], videoIds: [], text: '' };

export const CLIP_SORTS = ['newest', 'oldest', 'longest', 'shortest'] as const;
export type ClipSort = (typeof CLIP_SORTS)[number];

type Filterable = Pick<ClipCard, 'sessionId' | 'sourceId' | 'name' | 'tags'>;

/** What a clip's text search reads: its name, its players' full names, and its actions. */
const searchText = (c: Filterable) => [c.name, ...c.tags.flatMap((t) => [t.playerName ?? '', t.actionLabel])].join(' ').toLowerCase();

/**
 * The clips a query keeps. Sessions, players, and actions follow Highlights' rule (`matchClips`):
 * a clip stays when one of its tags has a chosen player and a chosen action. Every word of
 * `text` must appear in the clip's name, a player's name, or an action, whatever the case.
 */
export function filterClips<C extends Filterable>(clips: readonly C[], query: ClipQuery): C[] {
	const videos = new Set(query.videoIds);
	const words = query.text.toLowerCase().split(/\s+/).filter(Boolean);
	return matchClips(query, clips).filter((c) => {
		if (videos.size && !videos.has(c.sourceId)) return false;
		if (!words.length) return true;
		const text = searchText(c);
		return words.every((w) => text.includes(w));
	});
}

/** How many clips a chip would show: the query with that chip alone picked in its group. */
export function chipCount<C extends Filterable>(clips: readonly C[], query: ClipQuery, chip: Partial<Pick<ClipQuery, 'sessionIds' | 'playerIds' | 'actionKeys'>>): number {
	return filterClips(clips, { ...query, ...chip }).length;
}

type Sortable = Pick<ClipCard, 'sessionDate' | 'sessionId' | 'order' | 'inS' | 'outS'>;

const newest = (a: Sortable, b: Sortable) => b.sessionDate.localeCompare(a.sessionDate) || b.sessionId - a.sessionId || b.order - a.order;
const length = (c: Sortable) => c.outS - c.inS;

const SORTS: Record<ClipSort, (a: Sortable, b: Sortable) => number> = {
	newest,
	oldest: (a, b) => -newest(a, b),
	longest: (a, b) => length(b) - length(a) || newest(a, b),
	shortest: (a, b) => length(a) - length(b) || newest(a, b)
};

/** Clips in a sort's order. Newest is the latest session first and its last clip first. Equal lengths go newest first. */
export function sortClipsBy<C extends Sortable>(clips: readonly C[], by: ClipSort): C[] {
	return [...clips].sort(SORTS[by]);
}

/** The query and sort a Clips page URL carries: `?session=&player=&action=&video=` (each repeatable), `&q=&sort=`. */
export function readClipQuery(params: URLSearchParams): { query: ClipQuery; sort: ClipSort } {
	const ids = (key: string) => params.getAll(key).map(Number).filter((n) => Number.isInteger(n) && n > 0);
	const sort = params.get('sort');
	return {
		query: {
			sessionIds: ids('session'),
			playerIds: ids('player'),
			actionKeys: params.getAll('action').filter(Boolean),
			videoIds: ids('video'),
			text: params.get('q') ?? ''
		},
		sort: CLIP_SORTS.find((s) => s === sort) ?? 'newest'
	};
}

/** The Clips page with a query and sort, leaving out what is the default. */
export function clipsUrl(query: Partial<ClipQuery>, sort: ClipSort = 'newest'): string {
	const params = new URLSearchParams();
	for (const id of query.sessionIds ?? []) params.append('session', String(id));
	for (const id of query.playerIds ?? []) params.append('player', String(id));
	for (const key of query.actionKeys ?? []) params.append('action', key);
	for (const id of query.videoIds ?? []) params.append('video', String(id));
	if (query.text?.trim()) params.set('q', query.text.trim());
	if (sort !== 'newest') params.set('sort', sort);
	const search = params.toString();
	return search ? `/clips?${search}` : '/clips';
}

/** Highlights with a query's sessions, players, and actions picked. Videos, text, and sort stay here. */
export function highlightsUrl(query: Pick<ClipQuery, 'sessionIds' | 'playerIds' | 'actionKeys'>): string {
	const params = new URLSearchParams();
	for (const id of query.sessionIds) params.append('session', String(id));
	for (const id of query.playerIds) params.append('player', String(id));
	for (const key of query.actionKeys) params.append('action', key);
	const search = params.toString();
	return search ? `/highlights?${search}` : '/highlights';
}
