import { cropFilter, type Crop, type Size } from './crop.ts';
import type { ExportMode } from './domain.ts';
import { musicFilter } from './music.ts';
import { partFrames, REEL_FPS, titleFrames } from './reels.ts';

export const ENCODERS = ['libx264', 'h264_videotoolbox'] as const;
export type Encoder = (typeof ENCODERS)[number];

export const SPRITE = { columns: 10, tileWidth: 160, intervalS: 1 } as const;

export type SpriteIndex = {
	count: number;
	columns: number;
	tileWidth: number;
	tileHeight: number;
	intervalS: number;
};

/** One tile per started second: the first frame of each second. */
export function spriteIndex(durationS: number, width: number, height: number): SpriteIndex {
	const tileHeight = 2 * Math.round((SPRITE.tileWidth * height) / width / 2);
	return {
		count: Math.max(1, Math.ceil(durationS - 1e-6)),
		columns: SPRITE.columns,
		tileWidth: SPRITE.tileWidth,
		tileHeight,
		intervalS: SPRITE.intervalS
	};
}

const COMMON = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-y'];

/** MP4 output with only the mapped streams: no timecode track rebuilt from GoPro metadata. */
const MP4 = ['-write_tmcd', '0', '-movflags', '+faststart'];

const videoCodec: Record<Encoder, string[]> = {
	libx264: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-sc_threshold', '0'],
	h264_videotoolbox: ['-c:v', 'h264_videotoolbox', '-q:v', '60']
};

/**
 * The 720p scrubbing proxy: a keyframe every 15 frames and no B-frames, so any seek decodes at
 * most 14 frames.
 */
export function proxyArgs(o: { input: string; output: string; encoder: Encoder }): string[] {
	return [
		...COMMON,
		'-i', o.input,
		'-map', '0:v:0', '-map', '0:a:0?',
		'-vf', "scale=-2:'min(720,ih)',format=yuv420p",
		...videoCodec[o.encoder],
		'-g', '15', '-bf', '0',
		'-c:a', 'aac', '-b:a', '96k',
		...MP4,
		o.output
	];
}

/**
 * The sprite sheet, read from the proxy's keyframes only: the first keyframe of each second is
 * that second's first frame, since the proxy has one every 15 frames.
 */
export function spriteArgs(o: { proxy: string; output: string; index: SpriteIndex }): string[] {
	const rows = Math.ceil(o.index.count / o.index.columns);
	return [
		...COMMON,
		'-skip_frame', 'nokey',
		'-i', o.proxy,
		'-map', '0:v:0',
		'-vf',
		"select='isnan(prev_selected_t)+gt(floor(t),floor(prev_selected_t))'," +
			`scale=${o.index.tileWidth}:${o.index.tileHeight},tile=${o.index.columns}x${rows}`,
		'-frames:v', '1', '-q:v', '4', '-update', '1',
		o.output
	];
}

/**
 * Copy cuts at the keyframe at or before `in`, so the clip may start up to a GOP early. Encode
 * seeks to the in frame's exact start, truncated to the microsecond so it never rounds past
 * that frame, and keeps (out - in) frames: the first frame is the in frame, the last is out - 1.
 */
export function exportArgs(o: {
	input: string;
	output: string;
	inS: number;
	outS: number;
	fps: number;
	mode: ExportMode;
	encoder: Encoder;
}): string[] {
	const t = (s: number) => Math.max(0, s).toFixed(6);
	const maps = ['-map', '0:v:0', '-map', '0:a:0?'];
	if (o.mode === 'copy') {
		return [
			...COMMON,
			'-ss', t(o.inS), '-to', t(o.outS),
			'-i', o.input,
			...maps,
			'-c', 'copy', '-avoid_negative_ts', 'make_zero',
			...MP4,
			o.output
		];
	}
	const inFrame = Math.round(o.inS * o.fps);
	const outFrame = Math.round(o.outS * o.fps);
	const start = Math.floor((inFrame / o.fps) * 1e6) / 1e6;
	const encode =
		o.encoder === 'libx264'
			? ['-c:v', 'libx264', '-crf', '18', '-preset', 'fast']
			: ['-c:v', 'h264_videotoolbox', '-q:v', '75'];
	return [
		...COMMON,
		'-ss', t(start),
		'-i', o.input,
		'-t', t((outFrame - inFrame) / o.fps),
		...maps,
		...encode, '-pix_fmt', 'yuv420p',
		'-c:a', 'copy',
		...MP4,
		o.output
	];
}

/** VideoToolbox first: on an M1 Pro it encoded a reel part 1.2 to 1.4 times faster than libx264 at the same SSIM. */
export const REEL_ENCODERS: readonly Encoder[] = ['h264_videotoolbox', 'libx264'];

const reelCodec: Record<Encoder, string[]> = {
	libx264: ['-c:v', 'libx264', '-crf', '18', '-preset', 'fast'],
	h264_videotoolbox: ['-c:v', 'h264_videotoolbox', '-q:v', '75']
};

/**
 * Every part of a reel is 1080p30 limited-range BT.709 H.264 with 48 kHz stereo PCM, whatever
 * its source. The parts then share their H.264 parameter sets, so the concat can copy the video,
 * and the audio is one continuous run of samples that the concat encodes to AAC once.
 */
const REEL_FIT = `fps=${REEL_FPS},scale=1920:1080:force_original_aspect_ratio=decrease:out_range=tv,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p`;

/** A part's picture, `frames` frames of it: the source fitted and padded to 1080p, or the line's crop of it scaled up to 1080p. */
function reelFit(crop: Crop | null, source: Size, frames: number): string {
	return crop ? `fps=${REEL_FPS},${cropFilter(crop, source, frames)},setsar=1,format=yuv420p` : REEL_FIT;
}

const REEL_COLOR = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
const REEL_PCM = ['-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2'];
const SILENCE = ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'];

/** The opening title's font. Every Mac has it. */
export const REEL_FONT = '/System/Library/Fonts/Supplemental/Arial Bold.ttf';

/** A filter option's value escaped for the option, then for the filtergraph (ffmpeg-filters, "Notes on filtergraph escaping"). */
export function filterValue(s: string): string {
	return s.replace(/[\\':]/g, '\\$&').replace(/[\\'[\],;]/g, '\\$&');
}

function drawtext(o: Record<string, string | number>): string {
	return `drawtext=${Object.entries(o)
		.map(([k, v]) => `${k}=${filterValue(String(v))}`)
		.join(':')}`;
}

/** The longest line, in characters, that the title keeps on one line. */
const TITLE_LINE = 28;

/**
 * How the title sets a reel's name: one line, or two split at the space that best balances them,
 * at the largest size up to 120 px whose longest line fits 1600 px (Arial Bold averages about 0.6
 * of its size per character).
 */
export function titleLines(name: string): { lines: string[]; fontSize: number } {
	const text = name.trim().replace(/\s+/g, ' ');
	let lines = [text];
	if (text.length > TITLE_LINE) {
		for (let i = 0; i < text.length; i++) {
			if (text[i] !== ' ') continue;
			const split = [text.slice(0, i).replace(/ ·$/, ''), text.slice(i + 1).replace(/^· /, '')];
			if (Math.max(...split.map((l) => l.length)) < Math.max(...lines.map((l) => l.length))) lines = split;
		}
	}
	const longest = Math.max(1, ...lines.map((l) => l.length));
	return { lines, fontSize: Math.max(40, Math.min(120, Math.floor(1600 / (0.6 * longest)))) };
}

/** Where the title draws each line on the 1920x1080 frame: its text and the y of its baseline. */
export function titleLayout(name: string): { fontSize: number; lines: { text: string; baseline: number }[] } {
	const { lines, fontSize } = titleLines(name);
	const lineHeight = Math.round(fontSize * 1.2);
	const top = 540 - (lines.length * lineHeight) / 2;
	return { fontSize, lines: lines.map((text, i) => ({ text, baseline: Math.round(top + i * lineHeight + fontSize * 0.95) })) };
}

/** The title fades in from black over this long. */
export const TITLE_FADE_IN_S = 0.4;
/** The darkening and the name fade away over the title's last this long. */
export const TITLE_FADE_OUT_S = 0.5;
/** How dark the title's darkening is: black at this opacity over the frame. */
export const TITLE_DIM = 0.62;

/**
 * The darkening: black at `TITLE_DIM` over the frame, which on limited-range YUV moves luma toward
 * 16 and chroma toward 128 by the same share, so the colour stays. drawbox at black@0.62 on
 * yuv420p took the colour as well, and pure red came out as (30, 28, 24).
 */
const KEEP = Math.round((1 - TITLE_DIM) * 100) / 100;
const DARKEN = `lutyuv=y=16+(val-16)*${KEEP}:u=128+(val-128)*${KEEP}:v=128+(val-128)*${KEEP}`;

/**
 * The opening title: the first clip's first frame held for the title's length, darkened, with the
 * reel's name over it. It fades in from black, and the darkening and the name fade away over its
 * last half second, so it opens onto clip 1, which starts on that same frame framed the same way:
 * `crop` is clip 1's crop, whose start rect the title holds.
 */
export function reelTitleArgs(o: {
	input: string;
	inS: number;
	fps: number;
	crop: Crop | null;
	source: Size;
	name: string;
	titleS: number;
	audio: boolean;
	encoder: Encoder;
	font: string;
	output: string;
}): string[] {
	const frames = titleFrames(o.titleS);
	const start = Math.floor((Math.round(o.inS * o.fps) / o.fps) * 1e6) / 1e6;
	const { lines, fontSize } = titleLayout(o.name);
	const text = lines.map((line) =>
		drawtext({ fontfile: o.font, expansion: 'none', text: line.text, fontsize: fontSize, fontcolor: 'white', x: '(w-text_w)/2', y: `${line.baseline}-ascent` })
	);
	const fadeOut = Math.max(0, o.titleS - TITLE_FADE_OUT_S).toFixed(3);
	const graph = [
		`[0:v]trim=end_frame=1,loop=loop=-1:size=1,setpts=N/${REEL_FPS}/TB,${reelFit(o.crop && { start: o.crop.start, end: null }, o.source, frames)},split[bg][fg]`,
		`[fg]${DARKEN},${text.join(',')},format=yuva420p,fade=t=out:st=${fadeOut}:d=${TITLE_FADE_OUT_S}:alpha=1[card]`,
		`[bg][card]overlay=format=auto,fade=t=in:st=0:d=${TITLE_FADE_IN_S},format=yuv420p[v]`
	].join(';');
	return [
		...COMMON,
		'-ss', start.toFixed(6),
		'-i', o.input,
		...(o.audio ? SILENCE : []),
		'-filter_complex', graph,
		'-map', '[v]',
		...reelCodec[o.encoder], ...REEL_COLOR,
		'-frames:v', String(frames),
		...partAudio(o.audio ? 'source' : 'none', frames, '1:a:0'),
		'-f', 'mov',
		o.output
	];
}

/** Where a reel part's audio comes from: the clip's source, generated silence (a source with no audio), or nowhere. */
export type PartAudio = 'source' | 'silence' | 'none';

function partAudio(audio: PartAudio, frames: number, from: string): string[] {
	if (audio === 'none') return ['-an'];
	return ['-map', from, '-af', 'aresample=48000,apad', ...REEL_PCM, '-t', (frames / REEL_FPS).toFixed(6)];
}

/**
 * One clip of a reel, cut from the original with nothing drawn on it. It seeks to the start of the
 * in frame (truncated to the microsecond, as exact exports do) and writes whole 30 fps frames, so
 * the part starts on the padded in point and its audio and video are the same length. With a
 * `crop`, the picture is that part of the source's frame (`cropFilter`), scaled to 1080p.
 */
export function reelClipArgs(o: {
	input: string;
	output: string;
	inS: number;
	outS: number;
	fps: number;
	crop: Crop | null;
	source: Size;
	audio: PartAudio;
	encoder: Encoder;
}): string[] {
	const frames = partFrames(o.inS, o.outS);
	const start = Math.floor((Math.round(o.inS * o.fps) / o.fps) * 1e6) / 1e6;
	return [
		...COMMON,
		'-ss', start.toFixed(6),
		'-i', o.input,
		...(o.audio === 'silence' ? SILENCE : []),
		'-map', '0:v:0',
		'-vf', reelFit(o.crop, o.source, frames),
		...reelCodec[o.encoder], ...REEL_COLOR,
		'-frames:v', String(frames),
		...partAudio(o.audio, frames, o.audio === 'silence' ? '1:a:0' : '0:a:0'),
		'-f', 'mov',
		o.output
	];
}

/** The concat demuxer's list: one quoted path per part. */
export function concatList(paths: readonly string[]): string {
	return paths.map((p) => `file '${p.replace(/'/g, "'\\''")}'\n`).join('');
}

/** A song under a reel: its file, its volume, the clips' volume under it, the reel time of its first sample, and the reel's length. */
export type ReelMusic = { path: string; gain: number; originalGain: number; startS: number; durationS: number };

const MUSIC_FADE_S = 2;

/**
 * The song's part of the concat's filtergraph: its first sample put at `startS` (`musicFilter`), cut
 * to the reel's length, faded out over the last 2 seconds, then summed with the clips' sound when the
 * reel has it. The song input loops, so a song shorter than the reel starts again. Each loop of an mp3
 * leaves a gap in its timestamps, so the song is stamped again by sample count before the offset and
 * the cut. The sum is amerge and pan, not amix: with the video copied, amix in ffmpeg 6.1 cut up to
 * 70 ms off the end of the audio.
 */
function musicGraph(m: ReelMusic, original: boolean): string {
	const d = m.durationS;
	const fade = Math.min(MUSIC_FADE_S, d);
	const offset = musicFilter(m.startS);
	const song = `[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=N/SR/TB${offset && `,${offset}`},atrim=duration=${d.toFixed(6)},afade=t=out:st=${(d - fade).toFixed(6)}:d=${fade.toFixed(6)}`;
	if (!original) return `${song},volume=${m.gain}[a]`;
	return `${song}[m];[0:a][m]amerge=inputs=2,pan=stereo|c0=${m.originalGain}*c0+${m.gain}*c2|c1=${m.originalGain}*c1+${m.gain}*c3[a]`;
}

/**
 * Joins the parts: the video is copied, and the audio is encoded to AAC once over the whole reel.
 * A song is mixed in here, after the join, so the parts keep their uncompressed audio.
 */
export function reelConcatArgs(o: { list: string; output: string; audio: boolean; music: ReelMusic | null }): string[] {
	const audio = o.music
		? ['-filter_complex', musicGraph(o.music, o.audio), '-map', '[a]']
		: o.audio
			? ['-map', '0:a:0']
			: [];
	return [
		...COMMON,
		'-f', 'concat', '-safe', '0',
		'-i', o.list,
		...(o.music ? ['-stream_loop', '-1', '-i', o.music.path] : []),
		'-map', '0:v:0',
		'-c:v', 'copy',
		...audio,
		...(audio.length ? ['-c:a', 'aac', '-b:a', '160k'] : []),
		...MP4,
		o.output
	];
}

/** Reads the latest `out_time_us` from a chunk of `-progress` output, in seconds. */
export function progressSeconds(chunk: string): number | null {
	let last: number | null = null;
	for (const m of chunk.matchAll(/^out_time_us=(\d+)$/gm)) last = Number(m[1]) / 1e6;
	return last;
}
