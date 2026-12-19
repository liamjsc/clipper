// Checks that a reel shows each line's crop and that its opening title keeps its colour. Run from
// the repo root:
//   node --experimental-strip-types scripts/verify-reel-crop.mjs [workdir] [h264_videotoolbox|libx264]
//   node --experimental-strip-types scripts/verify-reel-crop.mjs --library <dir> --reel <id>
// The first form writes a 29.97 fps source (ffmpeg's moving testsrc2 with a red box on it), then
// renders a 2 s title, a line held at 2x, and a line moving from the full frame to 2.5x with the
// reel's own ffmpeg arguments, and joins them. The second reads a rendered reel's lines from a
// library's database, read-only. Either way it cuts the rect each sampled frame should show out of
// the source a second way, with crop at whole pixels and scale, and measures PSNR against the
// reel's frame and against a rect 4% off, so the check shows it can tell the two apart. The reel's
// frames must be the title's plus each line's, and the title must keep line 1's colour at 0.38 of
// each channel. The first form also reads the red box in the title.
import Database from 'better-sqlite3';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { frameSize, rectAt } from '../src/lib/crop.ts';
import { concatList, REEL_FONT, reelClipArgs, reelConcatArgs, reelTitleArgs } from '../src/lib/ffmpeg.ts';
import { partFrames, titleFrames } from '../src/lib/reels.ts';

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const run = (a) => execFileSync('ffmpeg', a, { maxBuffer: 1 << 30 });
const ffmpeg = (a) => run(['-hide_banner', '-loglevel', 'error', '-y', ...a]);
const probe = (a) => execFileSync('ffprobe', ['-v', 'error', ...a], { encoding: 'utf8' }).trim();
const HD = { width: 1920, height: 1080 };

/**
 * The first frame of a filter chain's output as raw pixels: `gray` is its luma plane as it is,
 * `rgb24` its colour. Crops are compared on luma, because the parts are tagged BT.709 and the
 * reference isn't, and converting each to RGB by its own matrix cost 20 dB on testsrc2's colours.
 */
const raw = (input, vf, pix) => ffmpeg([...input, '-vf', `${vf},format=${pix}`, '-fps_mode', 'passthrough', '-frames:v', '1', '-f', 'rawvideo', '-']);
const reelFrame = (reel, k, pix = 'gray') => raw(['-i', reel], `select=eq(n\\,${k})`, pix);

/**
 * What frame `n` of a line should show of `rect`, from the part's own seek and 30 fps frames. A
 * hold is cut on whole even pixels, as the plan has it. A move is placed to a fraction of a pixel,
 * so its rect is cut from the source scaled up 4x, to the nearest quarter pixel.
 */
function expected(line, n, rect, move) {
	const start = Math.floor((Math.round(line.inS * line.fps) / line.fps) * 1e6) / 1e6;
	const f = frameSize(line.size);
	const pad = f.width !== line.size.width || f.height !== line.size.height ? `pad=${f.width}:${f.height}:(ow-iw)/2:(oh-ih)/2,` : '';
	const k = move ? 4 : 1;
	const at = (v) => (move ? Math.round(v * k) : 2 * Math.round(v / 2));
	const [x, y, w, h] = [rect.x * f.width, rect.y * f.height, rect.w * f.width, rect.h * f.height].map(at);
	const up = move ? `scale=iw*${k}:ih*${k},` : '';
	return raw(['-ss', start.toFixed(6), '-i', line.path], `fps=30,select=eq(n\\,${n}),${pad}${up}crop=${w}:${h}:${x}:${y}:exact=1,scale=1920:1080:out_range=tv,format=yuv420p`, 'gray');
}

function psnr(a, b) {
	let se = 0;
	for (let i = 0; i < a.length; i++) se += (a[i] - b[i]) ** 2;
	return se === 0 ? Infinity : 10 * Math.log10((255 * 255 * a.length) / se);
}

/** The mean colour of a box of a 1920x1080 RGB frame. */
function mean(frame, x0, y0, x1, y1) {
	const sum = [0, 0, 0];
	for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let c = 0; c < 3; c++) sum[c] += frame[(y * 1920 + x) * 3 + c];
	return sum.map((v) => v / ((x1 - x0) * (y1 - y0)));
}

/** The title darkens line 1's first frame to 0.38 of each channel. A band above the name, at the title's middle, has to keep that ratio in every channel, or the colour went. */
function titleColour(reel, titleS) {
	const first = mean(reelFrame(reel, titleFrames(titleS), 'rgb24'), 200, 60, 1720, 300);
	const title = mean(reelFrame(reel, Math.round(titleFrames(titleS) / 2), 'rgb24'), 200, 60, 1720, 300);
	const ratios = title.map((v, c) => v / first[c]);
	check(ratios.every((r) => Math.abs(r - 0.38) <= 0.05), `the title keeps line 1's colour at 0.38 of each channel: R ${ratios[0].toFixed(3)}, G ${ratios[1].toFixed(3)}, B ${ratios[2].toFixed(3)} (line 1 starts at ${first.map(Math.round).join(', ')})`);
}

let failed = 0;
const check = (ok, what) => {
	console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`);
	if (!ok) failed++;
};

/** The rect moved 4% of the frame right, or left at the right edge, or zoomed in 4% when it is the full frame. */
function offRect(r) {
	if (r.w > 0.96) return { x: 0.02, y: 0.02, w: 0.96, h: 0.96 };
	return { ...r, x: r.x + 0.04 <= 1 - r.w ? r.x + 0.04 : r.x - 0.04 };
}

/** Every cropped line at its first, middle, and last frame: PSNR against its rect, and against the rect a little off. */
function compareLines(reel, lines, titleS) {
	let at = titleFrames(titleS);
	for (const [i, line] of lines.entries()) {
		const frames = partFrames(line.inS, line.outS);
		if (line.crop) {
			for (const n of [0, Math.floor(frames / 2), frames - 1]) {
				const rect = rectAt(line.crop, n / frames);
				const shown = reelFrame(reel, at + n);
				const move = !!line.crop.end;
				const right = psnr(shown, expected(line, n, rect, move));
				const wrong = psnr(shown, expected(line, n, offRect(rect), move));
				const zoom = (1 / rect.w).toFixed(2);
				check(right >= 30 && right - wrong >= 8, `line ${i + 1} (${line.crop.end ? 'move' : 'hold'}) frame ${n} of ${frames} at ${zoom}x: ${right.toFixed(1)} dB against its rect, ${wrong.toFixed(1)} dB against a rect 4% off`);
			}
		}
		at += frames;
	}
	return at;
}

if (flag('--library')) {
	const db = new Database(join(flag('--library'), 'clipper.db'), { readonly: true });
	const reelId = Number(flag('--reel'));
	const reel = db.prepare('SELECT path, title_s AS titleS FROM reels WHERE id = ?').get(reelId);
	const lines = db
		.prepare(
			`SELECT rc.in_s AS inS, rc.out_s AS outS, rc.crop, s.path, s.fps, s.width, s.height FROM reel_clips rc JOIN clips c ON c.id = rc.clip_id JOIN sources s ON s.id = c.source_id WHERE rc.reel_id = ? ORDER BY rc.position`
		)
		.all(reelId)
		.map((l) => ({ ...l, crop: l.crop && JSON.parse(l.crop), size: { width: l.width, height: l.height } }));
	const total = compareLines(reel.path, lines, reel.titleS);
	const count = Number(probe(['-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', reel.path]));
	check(count === total, `${reel.path.split('/').at(-1)} has ${count} frames, the title's and each line's (${total})`);
	if (reel.titleS > 0) titleColour(reel.path, reel.titleS);
} else {
	const dir = args[0] && !args[0].startsWith('--') ? args[0] : '/tmp/clipper-reel-crop';
	const encoder = args[1] ?? 'h264_videotoolbox';
	mkdirSync(dir, { recursive: true });
	const fps = 30000 / 1001;
	const source = join(dir, 'source.mp4');
	ffmpeg([
		'-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30000/1001:duration=20,drawbox=x=1300:y=60:w=300:h=150:color=red:t=fill',
		'-c:v', 'libx264', '-crf', '12', '-g', '60', '-bf', '2', '-pix_fmt', 'yuv420p', source
	]);
	const base = { path: source, fps, size: HD };
	const lines = [
		{ ...base, inS: 2.3, outS: 6.71, crop: { start: { x: 0.5, y: 0, w: 0.5, h: 0.5 }, end: null } },
		{ ...base, inS: 10.05, outS: 15.2, crop: { start: { x: 0, y: 0, w: 1, h: 1 }, end: { x: 0.3, y: 0.2, w: 0.4, h: 0.4 } } }
	];
	const titleS = 2;
	const parts = [join(dir, 'part-0-title.mov')];
	run(reelTitleArgs({ input: source, output: parts[0], inS: lines[0].inS, fps, crop: lines[0].crop, source: HD, name: 'Crop check', titleS, audio: false, encoder, font: REEL_FONT }));
	for (const [i, l] of lines.entries()) {
		parts.push(join(dir, `part-${i + 1}.mov`));
		run(reelClipArgs({ input: source, output: parts.at(-1), inS: l.inS, outS: l.outS, fps, crop: l.crop, source: HD, audio: 'none', encoder }));
	}
	const list = join(dir, 'list.txt');
	writeFileSync(list, concatList(parts));
	const reel = join(dir, 'reel.mp4');
	run(reelConcatArgs({ list, output: reel, audio: false, music: null }));

	const total = compareLines(reel, lines, titleS);
	const count = Number(probe(['-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', reel]));
	check(count === total, `the reel has ${count} frames, the title's and each line's (${total})`);

	// The red box is at (1300, 60) to (1600, 210) of the source. Line 1 holds the top right quarter at
	// 2x, and so does the title, so the box's middle lands at (2 * (1450 - 960), 2 * 135).
	const keep = 0.38;
	for (const [k, dim] of [
		[30, 1],
		[52, 1 - (52 / 30 - 1.5) / 0.5]
	]) {
		const [r, g, b] = mean(reelFrame(reel, k, 'rgb24'), 970, 260, 990, 280).map(Math.round);
		const want = Math.round(254 * (1 - (1 - keep) * dim));
		check(Math.abs(r - want) <= 12 && g <= 20 && b <= 20, `title frame ${k}: the red box reads (${r}, ${g}, ${b}), red at ${want} expected`);
	}
	titleColour(reel, titleS);
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
