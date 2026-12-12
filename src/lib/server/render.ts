import { asc, eq } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { concatList, REEL_ENCODERS, REEL_FONT, reelClipArgs, reelConcatArgs, reelTitleArgs, type Encoder } from '../ffmpeg.ts';
import { partFrames, REEL_FPS, reelDates, reelFileName, TITLE_S } from '../reels.ts';
import { clips, reelClips, reels, sources, type Reel } from './db/index.ts';
import { runFfmpeg } from './ffmpeg-runner.ts';
import { FFPROBE, type Library } from './library.ts';
import { reelCandidates } from './reels.ts';

const run = promisify(execFile);

async function hasAudio(path: string): Promise<boolean> {
	const { stdout } = await run(FFPROBE, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=index', '-of', 'csv=p=0', path]);
	return stdout.trim() !== '';
}

/** Reports render progress: the fraction done, and the part being encoded (1-based) out of all parts. */
export type ReelProgress = (fraction: number, part: number, parts: number) => void;

type Part = { frames: number; args: (encoder: Encoder, output: string) => string[] };

/** The share of progress the parts take. The concat, which copies video and encodes audio, takes the rest. */
const PARTS_SHARE = 0.97;

/**
 * Renders a reel's snapshot: each part (the title card, then every clip) is encoded to a temp
 * folder, the concat demuxer joins them into `<library>/reels/`, and the parts are deleted. If an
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
		.select({ clipId: reelClips.clipId, inS: reelClips.inS, outS: reelClips.outS, path: sources.path, fps: sources.fps, missing: sources.missing })
		.from(reelClips)
		.innerJoin(clips, eq(clips.id, reelClips.clipId))
		.innerJoin(sources, eq(sources.id, clips.sourceId))
		.where(eq(reelClips.reelId, reelId))
		.orderBy(asc(reelClips.position))
		.all();
	const gone = snapshot.find((s) => s.missing);
	if (snapshot.length === 0 || gone) {
		set({ status: 'failed', progress: 0, error: gone ? `${basename(gone.path)} is missing` : 'The reel has no clips.' });
		return;
	}
	set({ status: 'rendering', progress: 0, error: null });
	const started = performance.now();

	const candidates = new Map((await reelCandidates()).map((c) => [c.id, c]));
	const dates = reelDates(snapshot.map((s) => candidates.get(s.clipId)?.sessionStart).filter((d): d is string => d !== undefined));
	const withAudio = new Map<string, boolean>();
	if (reel.audio === 'original') for (const s of snapshot) if (!withAudio.has(s.path)) withAudio.set(s.path, await hasAudio(s.path));

	const parts: Part[] = [
		...(reel.titleCard
			? [{ frames: TITLE_S * REEL_FPS, args: (encoder: Encoder, output: string) => reelTitleArgs({ name: reel.name, dates, output, audio: reel.audio === 'original', encoder, font: REEL_FONT }) }]
			: []),
		...snapshot.map((s) => ({
			frames: partFrames(s.inS, s.outS),
			args: (encoder: Encoder, output: string) =>
				reelClipArgs({
					input: s.path,
					output,
					inS: s.inS,
					outS: s.outS,
					fps: s.fps,
					caption: reel.captions ? (candidates.get(s.clipId)?.name ?? null) : null,
					audio: reel.audio === 'none' ? 'none' : withAudio.get(s.path) ? 'source' : 'silence',
					encoder,
					font: REEL_FONT
				})
		}))
	];
	const total = parts.reduce((n, p) => n + p.frames, 0);

	const dir = await mkdtemp(join(tmpdir(), `clipper-reel-${reelId}-`));
	const file = reelFileName(reel.name, new Date(), (f) => join(lib.reels, f) !== reel.path && existsSync(join(lib.reels, f)));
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
				const result = await runFfmpeg(part.args(encoder, path), part.frames / REEL_FPS, (f) => progress(((done + f * part.frames) / total) * PARTS_SHARE, i + 1, parts.length), signal);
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
			const joined = await runFfmpeg(reelConcatArgs({ list, output: partial, audio: reel.audio === 'original' }), total / REEL_FPS, (f) => progress(PARTS_SHARE + f * (1 - PARTS_SHARE), parts.length, parts.length), signal);
			if (!joined.ok) error = joined.error;
			break;
		}
		if (error) {
			await rm(partial, { force: true });
			set(signal.aborted ? { status: 'queued', progress: 0 } : { status: 'failed', progress: 0, error });
			return;
		}
		await rename(partial, output);
		if (reel.path && reel.path !== output && reel.path.startsWith(lib.reels + '/')) await rm(reel.path, { force: true });
		const durationS = total / REEL_FPS;
		set({ status: 'ready', progress: 1, path: output, durationS, error: null, renderedAt: new Date().toISOString() });
		const seconds = (performance.now() - started) / 1000;
		console.log(`clipper reel ${file}: ${durationS.toFixed(1)}s of video in ${seconds.toFixed(1)}s (${(durationS / seconds).toFixed(2)}x)`);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}
