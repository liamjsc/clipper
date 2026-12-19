// Checks a reel's song mix. Run from the repo root:
//   node --experimental-strip-types scripts/verify-reel-music.mjs [workdir]
//   node --experimental-strip-types scripts/verify-reel-music.mjs --reels <with song.mp4> <same reel without.mp4> [original gain]
//   node --experimental-strip-types scripts/verify-reel-music.mjs --beats <reel.mp4> <click song> <song start s>
// With no reels, it writes footage whose sound is pink noise and a 6 s, 440 Hz tone as the song,
// makes a reel of a title and three clips with the reel's own ffmpeg arguments, and joins it twice:
// with the song and without. Either way it measures, in 0.5 s windows, the song's band (440 Hz) and
// everything else, and checks that the song plays to the end (looping), falls over the last 2 s,
// and that the clips' own sound is under it at the original gain.
// Then it joins the same parts with a click track as the song, starting 3 s into the reel and 5 s
// before it, and finds every click in the output. Each must land where the song's start puts it,
// loops included, within one AAC frame (1024 samples). --beats does the same for a rendered reel,
// with the click song it used (make one with --clicks <file.m4a>) and the start it was given.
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

const RATE = 48000;
const AAC_FRAME_S = 1024 / RATE;
const CLICK_LEVEL = 0.5;

/** The first channel of `file`'s audio at 48 kHz. */
function samples(file) {
	const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a:0', '-af', 'pan=mono|c0=c0', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
	return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
}

/** When each click starts, in seconds: a sample over half scale after 0.1 s with none. */
function onsets(x) {
	const found = [];
	let last = -Infinity;
	for (let i = 0; i < x.length; i++) {
		if (Math.abs(x[i]) < CLICK_LEVEL) continue;
		if (i - last > 0.1 * RATE) found.push(i / RATE);
		last = i;
	}
	return found;
}

/**
 * A click track: a 5 ms, 3 kHz burst at 0.25, 2.25, 4.25, and 6.25 s of a 7.5 s song, as AAC at
 * 44.1 kHz like a YouTube download. No click sits on the loop's seam, because a looped AAC song loses
 * its first frame (about 23 ms) each time it starts again.
 */
function writeClicks(file) {
	ffmpeg(['-loglevel', 'error', '-f', 'lavfi', '-i', 'aevalsrc=0.8*sin(2*PI*3000*t)*lt(mod(t+1.75\\,2)\\,0.005):s=44100:d=7.5', '-c:a', 'aac', '-b:a', '192k', file]);
}

/**
 * Finds every click in `reel` and checks it against where `song`'s clicks fall with its first sample
 * at `startS`, looping every song length, up to the fade. The song's clicks and length are read from
 * the song itself, decoded the way the mix decodes it.
 */
function measureBeats(reel, song, startS) {
	const songSamples = samples(song);
	const songS = songSamples.length / RATE;
	const clicks = onsets(songSamples);
	const video = probe(reel, 'v:0');
	const expected = [];
	for (let play = Math.max(0, Math.floor(-startS / songS)); startS + play * songS < video; play++) {
		for (const c of clicks) {
			const at = startS + play * songS + c;
			if (at >= 0 && at < video - 2.1) expected.push(at);
		}
	}
	const heard = onsets(samples(reel)).filter((t) => t < video - 2.1);
	const errors = expected.map((e, i) => (heard[i] ?? Infinity) - e);
	const worst = errors.reduce((w, e) => Math.max(w, Math.abs(e)), 0);
	console.log(`song ${songS.toFixed(6)} s with clicks at ${clicks.map((c) => c.toFixed(4)).join(', ')} s, starting at ${startS} s of a ${video.toFixed(3)} s reel`);
	console.log(`first click expected at ${expected[0]?.toFixed(4)} s, heard at ${heard[0]?.toFixed(4)} s (${((errors[0] ?? NaN) * 1000).toFixed(2)} ms)`);
	console.log(`${heard.length} clicks heard, ${expected.length} expected, worst ${(worst * 1000).toFixed(2)} ms off (one AAC frame is ${(AAC_FRAME_S * 1000).toFixed(2)} ms)`);
	const ok = heard.length === expected.length && worst < AAC_FRAME_S;
	console.log(ok ? 'PASS' : 'FAIL');
	if (!ok) process.exitCode = 1;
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
} else if (process.argv[2] === '--beats') {
	measureBeats(process.argv[3], process.argv[4], Number(process.argv[5]));
} else if (process.argv[2] === '--clicks') {
	writeClicks(process.argv[3]);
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
	run(reelConcatArgs({ list, output: mixed, audio: true, music: { path: song, gain: 1, originalGain: 0.35, startS: 0, durationS } }));
	measure(mixed, reference, 0.35);

	const clicks = join(dir, 'clicks.m4a');
	writeClicks(clicks);
	for (const startS of [3, -5]) {
		const out = join(dir, `reel-clicks-${startS}.mp4`);
		run(reelConcatArgs({ list, output: out, audio: true, music: { path: clicks, gain: 1, originalGain: 0.35, startS, durationS } }));
		console.log(`\nsong starting at ${startS} s:`);
		measureBeats(out, clicks, startS);
	}
}
