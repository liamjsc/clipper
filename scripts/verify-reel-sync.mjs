// Checks that a reel keeps audio in sync across its joins. Run from the repo root:
//   node --experimental-strip-types scripts/verify-reel-sync.mjs [workdir] [h264_videotoolbox|libx264]
// It writes a 29.97 fps source with one white frame a second and a 1 kHz tone exactly as long as
// that frame, makes a 2 s opening title and cuts five clips from it at odd offsets with the reel's
// own ffmpeg arguments, joins them, and measures the tone's onset against the white frame in the
// result.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { concatList, REEL_FONT, reelClipArgs, reelConcatArgs, reelTitleArgs } from '../src/lib/ffmpeg.ts';
import { partFrames, titleFrames } from '../src/lib/reels.ts';

const dir = process.argv[2] ?? '/tmp/clipper-reel-sync';
const encoder = process.argv[3] ?? 'h264_videotoolbox';
mkdirSync(dir, { recursive: true });
const ffmpeg = (args) => execFileSync('ffmpeg', args, { maxBuffer: 1 << 30 });
const probe = (args) => execFileSync('ffprobe', ['-v', 'error', ...args], { encoding: 'utf8' }).trim();

const source = join(dir, 'source.mp4');
const flashFrame = 'eq(mod(floor(t*30000/1001),30),0)';
const tone = `if(${flashFrame},0.5*sin(2*PI*1000*t),0)`;
ffmpeg([
	'-hide_banner', '-loglevel', 'error', '-y',
	'-f', 'lavfi', '-i', `color=c=black:s=1920x1080:r=30000/1001:d=40,drawbox=c=white:t=fill:enable='eq(mod(n,30),0)'`,
	'-f', 'lavfi', '-i', `aevalsrc='${tone}|${tone}':s=48000:d=40`,
	'-c:v', 'libx264', '-g', '60', '-bf', '2', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k',
	source
]);

const spans = [
	[2.3, 6.71],
	[10.05, 13.2],
	[15.9, 21.37],
	[24.6, 26.9],
	[30.11, 36.4]
];
const titleS = 2;
const title = join(dir, 'part-0-title.mov');
ffmpeg(reelTitleArgs({ input: source, output: title, inS: spans[0][0], fps: 30000 / 1001, crop: null, source: { width: 1920, height: 1080 }, name: 'Sync check', titleS, audio: true, encoder, font: REEL_FONT }));
const parts = [
	title,
	...spans.map(([inS, outS], i) => {
		const output = join(dir, `part-${i + 1}.mov`);
		ffmpeg(reelClipArgs({ input: source, output, inS, outS, fps: 30000 / 1001, crop: null, source: { width: 1920, height: 1080 }, audio: 'source', encoder }));
		return output;
	})
];

for (const part of parts) {
	const frames = Number(probe(['-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', part]));
	const samples = Number(probe(['-select_streams', 'a:0', '-show_entries', 'stream=duration_ts', '-of', 'csv=p=0', part]));
	const ok = samples === frames * 1600;
	console.log(`${part.split('/').at(-1)}: ${frames} frames, ${samples} samples${ok ? '' : '  MISMATCH'}`);
	if (!ok) process.exitCode = 1;
}

const list = join(dir, 'list.txt');
writeFileSync(list, concatList(parts));
const reel = join(dir, 'reel.mp4');
ffmpeg(reelConcatArgs({ list, output: reel, audio: true, music: null }));

const flashes = [];
let lit = false;
const movie = reel.replace(/[\\':]/g, '\\$&').replace(/[\\'[\],;]/g, '\\$&');
for (const row of probe(['-f', 'lavfi', '-i', `movie=${movie},signalstats`, '-show_entries', 'frame=pts_time:frame_tags=lavfi.signalstats.YAVG', '-of', 'csv=p=0']).split('\n')) {
	const [t, y] = row.split(',').map(Number);
	if (y > 128 && !lit) flashes.push(t);
	lit = y > 128;
}
const audioStart = Number(probe(['-select_streams', 'a:0', '-show_entries', 'stream=start_time', '-of', 'csv=p=0', reel]));
const pcm = ffmpeg(['-v', 'error', '-i', reel, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 's16le', '-']);
const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
const onsets = [];
let quiet = Infinity;
for (let i = 0; i < samples.length; i++) {
	if (Math.abs(samples[i]) > 2000) {
		if (quiet > 4800) onsets.push(audioStart + i / 48000);
		quiet = 0;
	} else quiet++;
}

const bounds = [titleFrames(titleS) / 30];
for (const [inS, outS] of spans) bounds.push(bounds.at(-1) + partFrames(inS, outS) / 30);
let worst = 0;
for (const f of flashes) {
	const a = onsets.reduce((best, o) => (Math.abs(o - f) < Math.abs(best - f) ? o : best), Infinity);
	const ms = (a - f) * 1000;
	worst = Math.max(worst, Math.abs(ms));
	const part = bounds.findIndex((b) => f < b);
	console.log(`part ${part} flash ${f.toFixed(3)}s  tone ${a.toFixed(4)}s  audio ${ms >= 0 ? '+' : ''}${ms.toFixed(1)} ms`);
}
const duration = Number(probe(['-show_entries', 'format=duration', '-of', 'csv=p=0', reel]));
console.log(`${flashes.length} flashes, ${onsets.length} tones, worst offset ${worst.toFixed(1)} ms, reel ${duration}s (expected ${bounds.at(-1).toFixed(3)}s)`);
if (flashes.length !== onsets.length || worst > 20) process.exitCode = 1;
