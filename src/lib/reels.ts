import { firstName } from './clips.ts';
import type { Crop } from './crop.ts';
import { REEL_AUDIO, REEL_ORDERS, type ReelAudio, type ReelOrder } from './domain.ts';
import { isMusicFile } from './music.ts';
import { dateName } from './sessions.ts';
import { frameStart } from './timecode.ts';

/** Every part of a reel is re-encoded to this rate, so parts from any source concatenate. */
export const REEL_FPS = 30;
export const PAD_STEP_S = 0.5;
export const PAD_MAX_S = 10;
/** How long the opening title can hold, in seconds. 0 is no title. */
export const TITLE_LENGTHS = [0, 1.5, 2, 3] as const;
/** The clips' own sound under music, unless the user moves it: low enough for the music, loud enough for the squeaks. */
export const ORIGINAL_UNDER_MUSIC = 0.35;

/** Which clips a reel takes. An empty list means all of that kind. */
export type ReelFilter = {
	sessionIds: number[];
	playerIds: number[];
	actionKeys: string[];
	/** Clips removed from this reel by hand. They stay out when it renders again. */
	excludeClipIds: number[];
};

export const ALL_CLIPS: ReelFilter = { sessionIds: [], playerIds: [], actionKeys: [], excludeClipIds: [] };

/** Everything that decides what a reel renders, except its name. */
export type ReelSpec = {
	filter: ReelFilter;
	padBeforeS: number;
	padAfterS: number;
	order: ReelOrder;
	audio: ReelAudio;
	/** The opening title's length, one of TITLE_LENGTHS. */
	titleS: number;
	/** A song in the library's music folder, or null for none. */
	musicPath: string | null;
	/** The song's volume, 0 to 1. */
	musicGain: number;
	/** The clips' own sound under the song, 0 to 1. Both gains are 1 with no song. */
	originalGain: number;
	/** The highlight time, in seconds, of the song's first sample. Negative opens the highlight partway into the song. 0 with no song. */
	musicStartS: number;
};

export const DEFAULT_SPEC: ReelSpec = {
	filter: ALL_CLIPS,
	padBeforeS: 1,
	padAfterS: 0.5,
	order: 'time',
	audio: 'original',
	titleS: 2,
	musicPath: null,
	musicGain: 1,
	originalGain: 1,
	musicStartS: 0
};

/** A clip's tag, with its action's own padding: null on a side where the action takes the reel's. */
export type ReelTag = {
	playerId: number | null;
	playerName: string | null;
	actionKey: string;
	padBeforeS: number | null;
	padAfterS: number | null;
};

/** A clip a reel can take, with what matching, ordering, and padding need. */
export type ReelCandidate = {
	id: number;
	sessionId: number;
	/** The session's date, `YYYY-MM-DD`. Time order sorts on it first. */
	sessionDate: string;
	/** The clip's place in its session's clip order, from 0. */
	order: number;
	name: string;
	sourceId: number;
	sourceDurationS: number;
	sourceFps: number;
	inS: number;
	outS: number;
	/** The clip's framing, which a line takes when a fill makes it. */
	crop: Crop | null;
	tags: readonly ReelTag[];
};

/** A clip as a reel cuts it. `inS` and `outS` are the padded span in the source. */
export type ReelLine<C extends ReelCandidate = ReelCandidate> = { clip: C; inS: number; outS: number };

/**
 * The clips a filter keeps, ignoring hand removals. With players or actions chosen, a clip stays
 * when one of its tags has a chosen player (if any are chosen) and a chosen action (if any are
 * chosen), so "Andrew, Steal" keeps Andrew's steals and not a clip where someone else stole. The
 * Clips page filters with the same rule.
 */
export function matchClips<C extends Pick<ReelCandidate, 'sessionId'> & { tags: readonly Pick<ReelTag, 'playerId' | 'actionKey'>[] }>(
	filter: Pick<ReelFilter, 'sessionIds' | 'playerIds' | 'actionKeys'>,
	clips: readonly C[]
): C[] {
	const sessions = new Set(filter.sessionIds);
	const players = new Set(filter.playerIds);
	const actions = new Set(filter.actionKeys);
	return clips.filter((c) => {
		if (sessions.size && !sessions.has(c.sessionId)) return false;
		if (!players.size && !actions.size) return true;
		return c.tags.some(
			(t) => (!players.size || (t.playerId !== null && players.has(t.playerId))) && (!actions.size || actions.has(t.actionKey))
		);
	});
}

/**
 * The clip's span widened by the padding, on whole frames of its source, and clamped to the source
 * file. A source is one chapter, so a padded clip never runs into the next chapter.
 */
export function padSpan(clip: { inS: number; outS: number; sourceDurationS: number; sourceFps: number }, beforeS: number, afterS: number) {
	const fps = clip.sourceFps;
	const last = Math.floor(clip.sourceDurationS * fps + 1e-4);
	const inFrame = Math.max(0, Math.round((clip.inS - beforeS) * fps));
	const outFrame = Math.min(last, Math.round((clip.outS + afterS) * fps));
	return { inS: frameStart(inFrame, fps), outS: frameStart(outFrame, fps) };
}

/**
 * The padding a clip gets: the reel's, except on a side where one of the clip's tagged actions has
 * its own. There the smallest of those actions' values wins, so a free throw stays tight even when
 * the clip is also tagged with an action that pads it wider.
 */
export function clipPadding(tags: readonly ReelTag[], reel: { padBeforeS: number; padAfterS: number }) {
	const side = (own: (number | null)[], reelS: number) => {
		const set = own.filter((s) => s !== null);
		return set.length ? Math.min(...set) : reelS;
	};
	return {
		padBeforeS: side(tags.map((t) => t.padBeforeS), reel.padBeforeS),
		padAfterS: side(tags.map((t) => t.padAfterS), reel.padAfterS)
	};
}

const byTime = (a: ReelCandidate, b: ReelCandidate) => a.sessionDate.localeCompare(b.sessionDate) || a.sessionId - b.sessionId || a.order - b.order;

/** A random number generator that gives the same sequence for the same seed (mulberry32). */
function seeded(seed: number) {
	let s = seed | 0;
	return () => {
		s = (s + 0x6d2b79f5) | 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * Clips in reel order. `time` is session by session in clip order. `player` groups clips by the
 * player of their first tag, preferring a player the filter chose, and puts clips with no player
 * last. `shuffle` is seeded by the clips' ids, so the same clips always shuffle the same way and
 * the preview matches the render.
 */
export function orderClips<C extends ReelCandidate>(clips: readonly C[], order: ReelOrder, filter: ReelFilter = ALL_CLIPS): C[] {
	const inTime = [...clips].sort(byTime);
	if (order === 'time') return inTime;
	if (order === 'player') {
		const chosen = new Set(filter.playerIds);
		const playerOf = (c: C) => {
			const named = c.tags.filter((t) => t.playerId !== null && t.playerName !== null);
			const t = named.find((t) => chosen.has(t.playerId!)) ?? named[0];
			return t ? t.playerName!.toLowerCase() : null;
		};
		const keyed = inTime.map((c) => ({ c, key: playerOf(c) }));
		return keyed
			.sort((a, b) => (a.key === null ? 1 : 0) - (b.key === null ? 1 : 0) || (a.key ?? '').localeCompare(b.key ?? ''))
			.map((k) => k.c);
	}
	let seed = 2166136261;
	for (const ch of inTime.map((c) => c.id).sort((a, b) => a - b).join(',')) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
	const random = seeded(seed);
	const out = [...inTime];
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[out[i], out[j]] = [out[j], out[i]];
	}
	return out;
}

/**
 * What a reel renders: its clips in order, each padded by `clipPadding`, and the matched clips
 * removed by hand.
 */
export function reelLines<C extends ReelCandidate>(spec: ReelSpec, candidates: readonly C[]): { lines: ReelLine<C>[]; removed: C[] } {
	const matched = matchClips(spec.filter, candidates);
	const out = new Set(spec.filter.excludeClipIds);
	const kept = orderClips(
		matched.filter((c) => !out.has(c.id)),
		spec.order,
		spec.filter
	);
	return {
		lines: kept.map((clip) => ({ clip, ...paddedSpan(clip, spec) })),
		removed: matched.filter((c) => out.has(c.id)).sort(byTime)
	};
}

/** The span a reel cuts from a clip: padded by `clipPadding` with the reel's padding. */
export function paddedSpan(clip: ReelCandidate, reel: { padBeforeS: number; padAfterS: number }): { inS: number; outS: number } {
	const pad = clipPadding(clip.tags, reel);
	return padSpan(clip, pad.padBeforeS, pad.padAfterS);
}

/** Output frames for a span of the source: the reel runs at REEL_FPS. */
export function partFrames(inS: number, outS: number): number {
	return Math.max(1, Math.round((outS - inS) * REEL_FPS));
}

/** Output frames of the opening title. */
export function titleFrames(titleS: number): number {
	return Math.round(titleS * REEL_FPS);
}

/** The reel's length in seconds: the title and each part on whole output frames. */
export function reelDuration(spans: readonly { inS: number; outS: number }[], titleS: number): number {
	return spans.reduce((n, s) => n + partFrames(s.inS, s.outS), titleFrames(titleS)) / REEL_FPS;
}

const plural = (label: string) => (/s$/i.test(label) ? label : `${label}s`);

/** "Andrew", "Andrew & Ben", "Andrew, Ben & Dan", then a count past `max`. */
function listOf(names: readonly string[], max: number, word: string): string | null {
	if (names.length === 0) return null;
	if (names.length > max) return `${names.length} ${word}`;
	return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} & ${names.at(-1)}`;
}

export type Known = {
	sessions: readonly { id: number; name: string }[];
	players: readonly { id: number; name: string }[];
	actions: readonly { key: string; label: string }[];
};

/**
 * A reel's default name from its filter: "Thursday, July 9, 2026 highlights", "Andrew highlights",
 * "Andrew · Steals", or "Andrew highlights · Thursday, July 9, 2026" when it also names one session.
 */
export function reelName(filter: ReelFilter, known: Known): string {
	const sessions = known.sessions.filter((s) => filter.sessionIds.includes(s.id)).map((s) => s.name);
	const who = listOf(
		known.players.filter((p) => filter.playerIds.includes(p.id)).map((p) => firstName(p.name)),
		3,
		'players'
	);
	const what = listOf(
		known.actions.filter((a) => filter.actionKeys.includes(a.key)).map((a) => plural(a.label)),
		3,
		'actions'
	);
	const where = sessions.length <= 2 ? listOf(sessions, 2, 'sessions') : null;
	const subject = [who, what].filter(Boolean).join(' · ');
	if (!subject) return where ? `${where} highlights` : 'Highlights';
	const base = what ? subject : `${subject} highlights`;
	return where ? `${base} · ${where}` : base;
}

/**
 * A fill as one line: "Thursday, July 9 · Liam · Score · 12 clips". Each kind of chip picked shows,
 * a session by its name with the year left off. With none picked it is "All clips".
 */
export function fillSummary(filter: ReelFilter, known: Known, clips: number): string {
	const parts = [
		listOf(known.sessions.filter((s) => filter.sessionIds.includes(s.id)).map((s) => s.name.replace(/, \d{4}$/, '')), 2, 'sessions'),
		listOf(known.players.filter((p) => filter.playerIds.includes(p.id)).map((p) => firstName(p.name)), 3, 'players'),
		listOf(known.actions.filter((a) => filter.actionKeys.includes(a.key)).map((a) => a.label), 3, 'play types')
	].filter((p) => p !== null);
	return [...(parts.length ? parts : ['All clips']), `${clips} ${clips === 1 ? 'clip' : 'clips'}`].join(' · ');
}

/**
 * The days a reel's clips come from: "Thursday, July 9, 2026" for one day, "July 9 and
 * December 11, 2026" for two, "July 9 to December 11, 2026" for more. `dates` are session dates.
 */
export function reelDates(dates: readonly string[]): string {
	const days = [...new Set(dates)].sort();
	if (days.length === 0) return '';
	if (days.length === 1) return dateName(days[0]);
	const fmt = (date: string, o: Intl.DateTimeFormatOptions) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
	const first = days[0];
	const last = days[days.length - 1];
	const head = fmt(first, first.slice(0, 4) === last.slice(0, 4) ? { month: 'long', day: 'numeric' } : { month: 'long', day: 'numeric', year: 'numeric' });
	const tail = fmt(last, { month: 'long', day: 'numeric', year: 'numeric' });
	return `${head} ${days.length === 2 ? 'and' : 'to'} ${tail}`;
}

/**
 * The files a reel's lines cut from that are not on this disk, each once, in line order. A reel
 * renders from the originals, so it can't render while any of these is gone.
 */
export function offlineFiles(lines: readonly { clipId: number }[], clips: ReadonlyMap<number, { fileName: string; offline: boolean }>): string[] {
	const files = lines.flatMap((l) => {
		const clip = clips.get(l.clipId);
		return clip?.offline ? [clip.fileName] : [];
	});
	return [...new Set(files)];
}

/** Why a reel can't render: "2 files are not on this disk: GX010097.mp4, GX010098.mp4. Put them back anywhere under raw/ to render." */
export function offlineNote(files: readonly string[]): string {
	const one = files.length === 1;
	return `${one ? '1 file is' : `${files.length} files are`} not on this disk: ${files.join(', ')}. Put ${one ? 'it' : 'them'} back anywhere under raw/ to render.`;
}

/** A copy's name: "<name> 2", or the next number no reel has. */
export function copyName(name: string, taken: readonly string[]): string {
	const names = new Set(taken);
	for (let n = 2; ; n++) if (!names.has(`${name} ${n}`)) return `${name} ${n}`;
}

/** "Andrew · Steals" is "andrew-steals". */
export function reelSlug(name: string): string {
	const slug = name
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return slug || 'reel';
}

/** `<slug>-<yyyymmdd>.mp4` on the local date of `when`, with `-2`, `-3` added while `taken` says the name is in use. */
export function reelFileName(name: string, when: Date, taken: (file: string) => boolean): string {
	const ymd = `${when.getFullYear()}${String(when.getMonth() + 1).padStart(2, '0')}${String(when.getDate()).padStart(2, '0')}`;
	const base = `${reelSlug(name)}-${ymd}`;
	for (let n = 1; ; n++) {
		const file = n === 1 ? `${base}.mp4` : `${base}-${n}.mp4`;
		if (!taken(file)) return file;
	}
}

type Parsed<T> = T | { error: string };

function idList(v: unknown, what: string): Parsed<number[]> {
	if (v === undefined) return [];
	if (!Array.isArray(v) || !v.every((x) => Number.isInteger(x) && x > 0)) return { error: `${what} must be a list of ids` };
	return [...new Set(v as number[])];
}

const num = (v: unknown, fallback: number) => (v === undefined || v === null || v === '' ? fallback : Number(v));

/** Room before and after each clip, in seconds. */
export type Padding = { padBeforeS: number; padAfterS: number };

/** Reads a reel's padding from a request: each side 0 to PAD_MAX_S seconds, and a side left out keeps `current`'s. */
export function parsePadding(input: unknown, current: Padding): Parsed<Padding> {
	const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
	const padBeforeS = num(o.padBeforeS, current.padBeforeS);
	const padAfterS = num(o.padAfterS, current.padAfterS);
	for (const p of [padBeforeS, padAfterS]) {
		if (!(p >= 0 && p <= PAD_MAX_S)) return { error: `Padding is 0 to ${PAD_MAX_S} seconds` };
	}
	return { padBeforeS, padAfterS };
}

/** Reads a reel's filter and settings from a request body. Missing fields take the defaults. */
export function parseReelSpec(input: unknown): Parsed<ReelSpec> {
	const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
	const f = (o.filter && typeof o.filter === 'object' ? o.filter : {}) as Record<string, unknown>;
	const sessionIds = idList(f.sessionIds, 'sessionIds');
	const playerIds = idList(f.playerIds, 'playerIds');
	const excludeClipIds = idList(f.excludeClipIds, 'excludeClipIds');
	for (const list of [sessionIds, playerIds, excludeClipIds]) if ('error' in list) return list;
	const keys = f.actionKeys ?? [];
	if (!Array.isArray(keys) || !keys.every((k) => typeof k === 'string' && k.length === 1)) return { error: 'actionKeys must be a list of letters' };

	const padding = parsePadding(o, DEFAULT_SPEC);
	if ('error' in padding) return padding;
	const order = o.order ?? DEFAULT_SPEC.order;
	if (!REEL_ORDERS.includes(order as ReelOrder)) return { error: `Order is ${REEL_ORDERS.join(', ')}` };
	const audio = o.audio ?? DEFAULT_SPEC.audio;
	if (!REEL_AUDIO.includes(audio as ReelAudio)) return { error: `Audio is ${REEL_AUDIO.join(' or ')}` };
	const titleS = num(o.titleS, DEFAULT_SPEC.titleS);
	if (!(TITLE_LENGTHS as readonly number[]).includes(titleS)) return { error: `The title holds ${TITLE_LENGTHS.join(', ')} seconds` };
	const musicPath = o.musicPath ?? null;
	if (musicPath !== null && (typeof musicPath !== 'string' || !isMusicFile(musicPath))) return { error: 'Music is a song in the music folder' };
	const musicGain = musicPath ? num(o.musicGain, 1) : 1;
	const originalGain = musicPath ? num(o.originalGain, ORIGINAL_UNDER_MUSIC) : 1;
	for (const g of [musicGain, originalGain]) {
		if (!(g >= 0 && g <= 1)) return { error: 'Volume is 0 to 1' };
	}
	const musicStartS = musicPath ? num(o.musicStartS, 0) : 0;
	if (!Number.isFinite(musicStartS)) return { error: 'The song starts at a number of seconds' };
	return {
		filter: {
			sessionIds: sessionIds as number[],
			playerIds: playerIds as number[],
			actionKeys: [...new Set((keys as string[]).map((k) => k.toLowerCase()))],
			excludeClipIds: excludeClipIds as number[]
		},
		...padding,
		order: order as ReelOrder,
		audio: audio as ReelAudio,
		titleS,
		musicPath,
		musicGain,
		originalGain,
		musicStartS
	};
}

/** The spec a saved reel renders with. */
export function reelSpecOf(r: ReelSpec): ReelSpec {
	return {
		filter: { ...r.filter },
		padBeforeS: r.padBeforeS,
		padAfterS: r.padAfterS,
		order: r.order,
		audio: r.audio,
		titleS: r.titleS,
		musicPath: r.musicPath,
		musicGain: r.musicGain,
		originalGain: r.originalGain,
		musicStartS: r.musicStartS
	};
}
