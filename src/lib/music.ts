/** The audio files the music folder offers, by extension, with the type each streams as. */
export const MUSIC_TYPES: Readonly<Record<string, string>> = {
	'.mp3': 'audio/mpeg',
	'.m4a': 'audio/mp4',
	'.wav': 'audio/wav',
	'.aac': 'audio/aac'
};

const extension = (name: string) => name.slice(name.lastIndexOf('.')).toLowerCase();

/** True for a plain file name in the music folder with an extension it offers. No paths, no hidden files. */
export function isMusicFile(name: string): boolean {
	return name.length > 0 && !/[/\\]/.test(name) && !name.startsWith('.') && name.lastIndexOf('.') > 0 && extension(name) in MUSIC_TYPES;
}

/** The type a song streams as. */
export function musicType(name: string): string {
	return MUSIC_TYPES[extension(name)] ?? 'application/octet-stream';
}

/** The songs in a folder listing, sorted by name whatever the case. */
export function songs(names: readonly string[]): string[] {
	return names.filter(isMusicFile).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

/** A song as the Highlights page lists it: its file name, and its length in seconds, or null when ffprobe couldn't read one. */
export type Song = { name: string; durationS: number | null };

/** A song's name without its extension, as the timeline labels it. */
export function songTitle(name: string): string {
	const dot = name.lastIndexOf('.');
	return dot > 0 ? name.slice(0, dot) : name;
}

/** The rate a reel's song is mixed at. */
const MIX_RATE = 48000;

/**
 * The filters that put a song's first sample at `startS` seconds of the reel, for a song already at
 * 48 kHz and stamped by sample count: a delay for a song that starts late, or a skip into it for one
 * that began before the reel. Empty at 0. Both count whole samples, so the start is exact.
 */
export function musicFilter(startS: number): string {
	const samples = Math.round(Math.abs(startS) * MIX_RATE);
	if (samples === 0) return '';
	return startS > 0 ? `adelay=${samples}S:all=1` : `atrim=start_sample=${samples},asetpts=N/SR/TB`;
}

/** Part of a song on the reel's clock, from `fromS` to `toS`: its first play (`play` 0) or a loop. */
export type SongSpan = { fromS: number; toS: number; play: number };

/**
 * Where a song of `songS` seconds plays in a reel of `reelS` seconds when its first sample falls at
 * `startS`: its first play and each loop that fills the rest of the reel, each cut to the reel.
 * `skippedS` is how far into the song the reel opens, 0 unless the song began before it.
 */
export function musicSpan(startS: number, songS: number, reelS: number): { spans: SongSpan[]; repeats: number; skippedS: number } {
	const spans: SongSpan[] = [];
	if (songS > 0) {
		for (let play = Math.max(0, Math.floor(-startS / songS)); spans.length < 1000; play++) {
			const fromS = play === 0 ? startS : startS + play * songS;
			if (fromS >= reelS) break;
			if (fromS + songS > 0) spans.push({ fromS: Math.max(0, fromS), toS: Math.min(reelS, fromS + songS), play });
		}
	}
	return { spans, repeats: spans.filter((s) => s.play > 0).length, skippedS: Math.max(0, -startS) };
}

/** How much of a song's first play stays on the reel however far it slides, so it can still be grabbed. */
const KEEP_S = 0.1;

/** A song's start held to [−songS, reelS), keeping a little of its first play on the reel. */
export function clampMusicStart(startS: number, songS: number, reelS: number): number {
	const lo = Math.min(0, KEEP_S - songS);
	const hi = Math.max(0, reelS - KEEP_S);
	return Math.min(hi, Math.max(lo, startS));
}

/** How near, in pixels, a sliding song's start snaps to the reel's start or a cut. */
export const SNAP_PX = 6;

/** A song's start snapped to 0 or the nearest of `cuts` (seconds on the reel's clock) within 6 px at `pxPerS`. */
export function snapMusicStart(startS: number, cuts: readonly number[], pxPerS: number): number {
	if (!(pxPerS > 0)) return startS;
	let best = startS;
	let gap = SNAP_PX / pxPerS;
	for (const cut of [0, ...cuts]) {
		const d = Math.abs(cut - startS);
		if (d <= gap) [best, gap] = [cut, d];
	}
	return best;
}

/** Where in the song the reel is at `t`, looping as the render does, or null before its first sample. */
export function songTimeAt(t: number, startS: number, songS: number): number | null {
	const into = t - startS;
	return into < 0 ? null : into % songS;
}

/** A song's position for the timeline's readout, to a tenth of a second: "0:12.0", "1:05.3". */
export function songClock(s: number): string {
	const tenths = Math.round(Math.abs(s) * 10);
	return `${Math.floor(tenths / 600)}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`;
}
