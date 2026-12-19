import { asc, eq } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { concatList, REEL_ENCODERS, REEL_FONT, reelClipArgs, reelConcatArgs, reelTitleArgs, type Encoder } from '../ffmpeg.ts';
import { partFrames, REEL_FPS, reelFileName, titleFrames } from '../reels.ts';
import { clips, reelClips, reels, sources, type Reel } from './db/index.ts';
import { runFfmpeg } from './ffmpeg-runner.ts';
import { FFPROBE, type Library } from './library.ts';

const run = promisify(execFile);

async function hasAudio(path: string): Promise<boolean> {
	const { stdout } = await run(FFPROBE, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=index', '-of', 'csv=p=0', path]);
	return stdout.trim() !== '';
}

/** Reports render progress: the fraction done, and the clip being encoded (from 1, or 0 for the title) out of all clips. */
export type ReelProgress = (fraction: number, part: number, parts: number) => void;

type Part = { frames: number; args: (encoder: Encoder, output: string) => string[] };

/** The share of progress the parts take. The concat, which copies video and encodes audio, takes the rest. */
const PARTS_SHARE = 0.97;

/**
 * Renders a reel's snapshot: the opening title and each clip are encoded to a temp folder as one
 * part each, the concat demuxer joins them into `<library>/reels/`, and the parts are deleted. If an
 * encoder fails, the whole reel starts again with the next one, because parts from different
 * encoders don't concatenate. A stopped render goes back to `queued`.
 */
export async function renderReel(lib: Library, reelId: number, signal: AbortSignal, progress: ReelProgress): Promise<void> {
	const set = (values: Partial<Reel>) => lib.db.update(reels).set(values).where(eq(reels.id, reelId)).run();
	try {
		await render(lib, reelId, signal, progress, set);
	} catch (e) {
		set(signal.aborted ? { status: 'queued', progress: 0 } : { status: 'failed', progress: 0, error: e instanceof Error ? e.message : String(e) });
	}
}

async function render(lib: Library, reelId: number, signal: AbortSignal, progress: ReelProgress, set: (values: Partial<Reel>) => void): Promise<void> {
	const reel = lib.db.select().from(reels).where(eq(reels.id, reelId)).get();
	if (!reel) return;
	const snapshot = lib.db
		.select({
			clipId: reelClips.clipId,
			inS: reelClips.inS,
			outS: reelClips.outS,
			crop: reelClips.crop,
			path: sources.path,
			fps: sources.fps,
			width: sources.width,
			height: sources.height,
			missing: sources.missing
		})
		.from(reelClips)
		.innerJoin(clips, eq(clips.id, reelClips.clipId))
		.innerJoin(sources, eq(sources.id, clips.sourceId))
		.where(eq(reelClips.reelId, reelId))
		.orderBy(asc(reelClips.position))
		.all();
	const gone = snapshot.find((s) => s.missing);
	const song = reel.musicPath ? join(lib.music, reel.musicPath) : null;
	const unready =
		snapshot.length === 0 ? 'The highlight has no clips.'
		: gone ? `${basename(gone.path)} is missing`
		: song && !existsSync(song) ? `${reel.musicPath} is not in the music folder`
		: null;
	if (unready) {
		set({ status: 'failed', progress: 0, error: unready });
		return;
	}
	set({ status: 'rendering', progress: 0, error: null });
	const started = performance.now();

	const withAudio = new Map<string, boolean>();
	if (reel.audio === 'original') for (const s of snapshot) if (!withAudio.has(s.path)) withAudio.set(s.path, await hasAudio(s.path));

	const clipParts: Part[] = snapshot.map((s) => ({
		frames: partFrames(s.inS, s.outS),
		args: (encoder: Encoder, output: string) =>
			reelClipArgs({
				input: s.path,
				output,
				inS: s.inS,
				outS: s.outS,
				fps: s.fps,
				crop: s.crop,
				source: { width: s.width, height: s.height },
				audio: reel.audio === 'none' ? 'none' : withAudio.get(s.path) ? 'source' : 'silence',
				encoder
			})
	}));
	const first = snapshot[0];
	const title: Part = {
		frames: titleFrames(reel.titleS),
		args: (encoder, output) =>
			reelTitleArgs({
				input: first.path,
				inS: first.inS,
				fps: first.fps,
				crop: first.crop,
				source: { width: first.width, height: first.height },
				name: reel.name,
				titleS: reel.titleS,
				audio: reel.audio === 'original',
				encoder,
				font: REEL_FONT,
				output
			})
	};
	const parts = reel.titleS > 0 ? [title, ...clipParts] : clipParts;
	/** The clip a part shows, from 1. The title is 0. */
	const clipOf = (i: number) => i + clipParts.length - parts.length + 1;
	const total = parts.reduce((n, p) => n + p.frames, 0);

	const dir = await mkdtemp(join(tmpdir(), `clipper-reel-${reelId}-`));
	const file = reelFileName(reel.name, new Date(), (f) => existsSync(join(lib.reels, f)));
	const output = join(lib.reels, file);
	const partial = output.replace(/\.mp4$/, '.part.mp4');
	let error = '';
	try {
		for (const encoder of REEL_ENCODERS) {
			error = '';
			const paths: string[] = [];
			let done = 0;
			for (const [i, part] of parts.entries()) {
				const path = join(dir, `${String(i).padStart(3, '0')}.mov`);
				const result = await runFfmpeg(part.args(encoder, path), part.frames / REEL_FPS, (f) => progress(((done + f * part.frames) / total) * PARTS_SHARE, clipOf(i), clipParts.length), signal);
				if (!result.ok) {
					error = result.error;
					break;
				}
				paths.push(path);
				done += part.frames;
				set({ progress: (done / total) * PARTS_SHARE });
			}
			if (error && !signal.aborted) continue;
			if (error) break;
			const list = join(dir, 'list.txt');
			await writeFile(list, concatList(paths));
			const music = song ? { path: song, gain: reel.musicGain, originalGain: reel.originalGain, startS: reel.musicStartS, durationS: total / REEL_FPS } : null;
			const joined = await runFfmpeg(reelConcatArgs({ list, output: partial, audio: reel.audio === 'original', music }), total / REEL_FPS, (f) => progress(PARTS_SHARE + f * (1 - PARTS_SHARE), clipParts.length, clipParts.length), signal);
			if (!joined.ok) error = joined.error;
			break;
		}
		if (error) {
			await rm(partial, { force: true });
			set(signal.aborted ? { status: 'queued', progress: 0 } : { status: 'failed', progress: 0, error });
			return;
		}
		await rename(partial, output);
		const durationS = total / REEL_FPS;
		set({ status: 'ready', progress: 1, path: output, durationS, error: null, renderedAt: new Date().toISOString() });
		const seconds = (performance.now() - started) / 1000;
		console.log(`clipper reel ${file}: ${durationS.toFixed(1)}s of video in ${seconds.toFixed(1)}s (${(durationS / seconds).toFixed(2)}x)`);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}
