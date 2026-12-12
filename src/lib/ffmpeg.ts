import type { ExportMode } from './domain.ts';
import { partFrames, REEL_FPS } from './reels.ts';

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
const REEL_COLOR = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
const REEL_PCM = ['-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2'];
const SILENCE = ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'];

/** Where a reel part's audio comes from: the clip's source, generated silence (a source with no audio), or nowhere. */
export type PartAudio = 'source' | 'silence' | 'none';

function partAudio(audio: PartAudio, frames: number, from: string): string[] {
	if (audio === 'none') return ['-an'];
	return ['-map', from, '-af', 'aresample=48000,apad', ...REEL_PCM, '-t', (frames / REEL_FPS).toFixed(6)];
}

/**
 * One clip of a reel, cut from the original with nothing drawn on it. It seeks to the start of the
 * in frame (truncated to the microsecond, as exact exports do) and writes whole 30 fps frames, so
 * the part starts on the padded in point and its audio and video are the same length.
 */
export function reelClipArgs(o: { input: string; output: string; inS: number; outS: number; fps: number; audio: PartAudio; encoder: Encoder }): string[] {
	const frames = partFrames(o.inS, o.outS);
	const start = Math.floor((Math.round(o.inS * o.fps) / o.fps) * 1e6) / 1e6;
	return [
		...COMMON,
		'-ss', start.toFixed(6),
		'-i', o.input,
		...(o.audio === 'silence' ? SILENCE : []),
		'-map', '0:v:0',
		'-vf', REEL_FIT,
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

/** Joins the parts: the video is copied, and the audio is encoded to AAC once over the whole reel. */
export function reelConcatArgs(o: { list: string; output: string; audio: boolean }): string[] {
	return [
		...COMMON,
		'-f', 'concat', '-safe', '0',
		'-i', o.list,
		'-map', '0:v:0',
		'-c:v', 'copy',
		...(o.audio ? ['-map', '0:a:0', '-c:a', 'aac', '-b:a', '160k'] : []),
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
