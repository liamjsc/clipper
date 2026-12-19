// Checks a reel's song mix. Run from the repo root:
//   node --experimental-strip-types scripts/verify-reel-music.mjs [workdir]
//   node --experimental-strip-types scripts/verify-reel-music.mjs --reels <with song.mp4> <same reel without.mp4> [original gain]
// With no reels, it writes footage whose sound is pink noise and a 6 s, 440 Hz tone as the song,
// makes a reel of a title and three clips with the reel's own ffmpeg arguments, and joins it twice:
// with the song and without. Either way it measures, in 0.5 s windows, the song's band (440 Hz) and
// everything else, and checks that the song plays to the end (looping), falls over the last 2 s,
// and that the clips' own sound is under it at the original gain.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { concatList, REEL_FONT, reelClipArgs, reelConcatArgs, reelTitleArgs } from '../src/lib/ffmpeg.ts';
import { partFrames, titleFrames } from '../src/lib/reels.ts';

const SONG_HZ = 440;
const WINDOW_S = 0.5;
const run = (args) => execFileSync('ffmpeg', args, { maxBuffer: 1 << 30 });
const ffmpeg = (args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { encoding: 'utf8', maxBuffer: 1 << 30 });
const probe = (file, entry) => Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', entry, '-show_entries', 'stream=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim());

/** RMS level in dB of each 0.5 s window of `file`'s audio after `filter`. */
function windows(file, filter) {
	const { stdout } = ffmpeg(['-i', file, '-map', '0:a:0', '-af', `${filter},asetnsamples=n=${48000 * WINDOW_S}:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-`, '-f', 'null', '-']);
	return [...stdout.matchAll(/RMS_level=(-?[\d.]+|-inf)/g)].map((m) => (m[1] === '-inf' ? -120 : Number(m[1])));
}

const SONG = `aresample=48000,bandpass=f=${SONG_HZ}:width_type=h:w=30,bandpass=f=${SONG_HZ}:width_type=h:w=30`;
const REST = `aresample=48000,bandreject=f=${SONG_HZ}:width_type=h:w=60,bandreject=f=${SONG_HZ}:width_type=h:w=60`;

/** RMS level in dB of the whole audio of `file` after `filter`. */
function rms(file, filter) {
	const { stderr } = ffmpeg(['-i', file, '-map', '0:a:0', '-af', `${filter},astats=measure_perchannel=none`, '-f', 'null', '-']);
	return Number(stderr.match(/RMS level dB: (-?[\d.]+)/)[1]);
}

function measure(mixed, reference, originalGain) {
	const video = probe(mixed, 'v:0');
	const audio = probe(mixed, 'a:0');
	const song = windows(mixed, SONG);
	const fadeFrom = Math.floor((video - 2) / WINDOW_S);
	const steady = song.slice(1, fadeFrom);
	const median = [...steady].sort((a, b) => a - b)[Math.floor(steady.length / 2)];
	const flat = steady.every((db) => Math.abs(db - median) < 2);
	const tail = song.slice(fadeFrom);
	const falls = tail.every((db, i) => i === 0 || db < tail[i - 1]);
	const drop = median - tail.at(-1);
	const under = rms(mixed, REST) - rms(reference, REST);
	const expected = 20 * Math.log10(originalGain);

	console.log(`video ${video.toFixed(3)} s, audio ${audio.toFixed(3)} s`);
	console.log(`song band by 0.5 s window (dB): ${song.map((db) => db.toFixed(1)).join(' ')}`);
	console.log(`song steady at ${median.toFixed(1)} dB until ${(fadeFrom * WINDOW_S).toFixed(1)} s: ${flat ? 'yes' : 'NO'}`);
	console.log(`last 2 s: ${tail.map((db) => db.toFixed(1)).join(' → ')} dB, falling: ${falls ? 'yes' : 'NO'}, ${drop.toFixed(1)} dB down at the end`);
	console.log(`clips' own sound under the song: ${under.toFixed(2)} dB against the reel without it (expected ${expected.toFixed(2)})`);
	const ok = Math.abs(audio - video) < 0.005 && flat && falls && drop > 12 && Math.abs(under - expected) < 1;
	console.log(ok ? 'PASS' : 'FAIL');
	if (!ok) process.exitCode = 1;
}

if (process.argv[2] === '--reels') {
	measure(process.argv[3], process.argv[4], Number(process.argv[5] ?? 0.35));
} else {
	const dir = process.argv[2] ?? '/tmp/clipper-reel-music';
	mkdirSync(dir, { recursive: true });
	const source = join(dir, 'source.mp4');
	ffmpeg([
		'-loglevel', 'error',
		'-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30000/1001:d=30',
		'-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.3:sample_rate=48000:d=30',
		'-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', source
	]);
	const song = join(dir, 'song.mp3');
	ffmpeg(['-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=${SONG_HZ}:sample_rate=44100:duration=6`, '-c:a', 'libmp3lame', '-q:a', '2', song]);

	const spans = [[2.3, 6.71], [10.05, 15.2], [18.9, 26.37]];
	const encoder = 'libx264';
	const parts = [join(dir, 'title.mov')];
	run(reelTitleArgs({ input: source, output: parts[0], inS: spans[0][0], fps: 30000 / 1001, crop: null, source: { width: 1920, height: 1080 }, name: 'Music check', titleS: 2, audio: true, encoder, font: REEL_FONT }));
	for (const [i, [inS, outS]] of spans.entries()) {
		parts.push(join(dir, `part-${i + 1}.mov`));
		run(reelClipArgs({ input: source, output: parts.at(-1), inS, outS, fps: 30000 / 1001, crop: null, source: { width: 1920, height: 1080 }, audio: 'source', encoder }));
	}
	const list = join(dir, 'list.txt');
	writeFileSync(list, concatList(parts));
	const durationS = spans.reduce((n, [inS, outS]) => n + partFrames(inS, outS), titleFrames(2)) / 30;
	const reference = join(dir, 'reel-without.mp4');
	const mixed = join(dir, 'reel-with-song.mp4');
	run(reelConcatArgs({ list, output: reference, audio: true, music: null }));
	run(reelConcatArgs({ list, output: mixed, audio: true, music: { path: song, gain: 1, originalGain: 0.35, durationS } }));
	measure(mixed, reference, 0.35);
}
