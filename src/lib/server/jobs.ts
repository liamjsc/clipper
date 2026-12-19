import { and, asc, eq, isNull } from 'drizzle-orm';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { playerNames } from '../clips.ts';
import type { ExportMode, ExportState, YouTubePrivacy } from '../domain.ts';
import { exportFileName, exportFolder } from '../exportName.ts';
import { ENCODERS, exportArgs, proxyArgs, spriteArgs, spriteIndex, type Encoder } from '../ffmpeg.ts';
import { sourceOffsets } from '../sources.ts';
import { formatClock } from '../timecode.ts';
import type { VideoMeta } from '../youtube.ts';
import type { SongJob } from '../ytdlp.ts';
import { clips, exports, reels, sessions, sources, type Source } from './db/index.ts';
import { runFfmpeg } from './ffmpeg-runner.ts';
import { library, type Library } from './library.ts';
import { sessionClips, sessionSources } from './queries.ts';
import { renderReel } from './render.ts';
import { uploadReel } from './youtube.ts';
import { downloadSong } from './ytdlp.ts';

type Job = { kind: 'proxy'; source: Source } | { kind: 'export'; clipId: number; mode: ExportMode } | { kind: 'reel'; reelId: number };

/** The running job. A reel also says which of its parts is encoding. */
export type Running = { kind: Job['kind']; id: number; fraction: number; part?: number; parts?: number };

/**
 * A reel's upload to YouTube: queued, uploading with the fraction YouTube has, done with the
 * privacy YouTube set, or failed with why. In memory only: the reels table keeps finished ones.
 */
export type UploadState =
	| { status: 'queued' | 'uploading'; fraction: number; asked: YouTubePrivacy }
	| { status: 'done'; asked: YouTubePrivacy; got: string }
	| { status: 'failed'; asked: YouTubePrivacy; error: string };

type State = {
	running: Running | null;
	/** Aborts the running job and resolves once it has settled. */
	stop: (() => Promise<void>) | null;
	/** While held, no job starts. A library switch holds the queue. */
	held: boolean;
	encoder: Encoder | null;
	exportQueue: { clipId: number; mode: ExportMode }[];
	/** In memory only: a restart drops queued exports; the exports table keeps finished ones. */
	exportState: Map<number, ExportState>;
	/**
	 * Uploads run in their own lane, one at a time beside ffmpeg's, because they wait on the network
	 * and would otherwise hold proxies and renders for minutes.
	 */
	uploadQueue: { reelId: number; meta: VideoMeta }[];
	uploads: Map<number, UploadState>;
	uploading: { reelId: number; stop: () => Promise<void> } | null;
};

const cache = globalThis as { clipperJobs?: State };
const state: State = (cache.clipperJobs ??= {
	running: null,
	stop: null,
	held: false,
	encoder: null,
	exportQueue: [],
	exportState: new Map(),
	uploadQueue: [],
	uploads: new Map(),
	uploading: null
});

/**
 * Song downloads from YouTube, one at a time in their own lane, since they wait on the network. In
 * memory only, like uploads. It has its own singleton so a hot reload never finds a queue state
 * without it.
 */
type SongLane = {
	queue: { id: number; url: string }[];
	jobs: Map<number, { url: string; job: SongJob }>;
	running: { id: number; stop: () => Promise<void> } | null;
	lastId: number;
};

const songCache = globalThis as { clipperSongs?: SongLane };
const songLane: SongLane = (songCache.clipperSongs ??= { queue: [], jobs: new Map(), running: null, lastId: 0 });

export function running(): Running | null {
	return state.running;
}

export function exportStates(): [number, ExportState][] {
	return [...state.exportState];
}

/** Queues clip exports ahead of any pending proxies. Queuing a queued clip again updates its mode. */
export function queueExports(clipIds: number[], mode: ExportMode): void {
	for (const clipId of clipIds) {
		const queued = state.exportQueue.find((j) => j.clipId === clipId);
		if (queued) queued.mode = mode;
		else state.exportQueue.push({ clipId, mode });
		if (state.exportState.get(clipId)?.status !== 'running') state.exportState.set(clipId, { mode, status: 'queued' });
	}
	pump();
}

export function uploadStates(): Map<number, UploadState> {
	return state.uploads;
}

/** Queues a reel's upload, unless it is already queued or uploading. */
export function queueUpload(reelId: number, meta: VideoMeta): void {
	const now = state.uploads.get(reelId)?.status;
	if (now === 'queued' || now === 'uploading') return;
	state.uploadQueue.push({ reelId, meta });
	state.uploads.set(reelId, { status: 'queued', fraction: 0, asked: meta.privacy });
	pumpUploads();
}

/** Stops a reel's upload, queued or running, and forgets it. */
export async function stopUpload(reelId: number): Promise<void> {
	state.uploadQueue = state.uploadQueue.filter((j) => j.reelId !== reelId);
	state.uploads.delete(reelId);
	if (state.uploading?.reelId === reelId) await state.uploading.stop();
}

function pumpUploads(): void {
	if (state.held || state.uploading) return;
	const job = state.uploadQueue.shift();
	if (!job) return;
	const lib = library();
	const abort = new AbortController();
	const asked = job.meta.privacy;
	const now: UploadState = { status: 'uploading', fraction: 0, asked };
	state.uploads.set(job.reelId, now);
	const settle = (next: UploadState) => {
		if (state.uploads.get(job.reelId) === now) state.uploads.set(job.reelId, next);
	};
	const done = uploadReel(lib, job.reelId, job.meta, abort.signal, (f) => (now.fraction = f))
		.then((video) => settle({ status: 'done', asked, got: video.privacy }))
		.catch((e) => {
			if (!abort.signal.aborted) settle({ status: 'failed', asked, error: e instanceof Error ? e.message : String(e) });
		})
		.finally(() => {
			state.uploading = null;
			pumpUploads();
		});
	state.uploading = {
		reelId: job.reelId,
		stop: () => {
			abort.abort();
			return done;
		}
	};
}

export function songJobs(): [number, SongJob][] {
	return [...songLane.jobs].map(([id, { job }]) => [id, job]);
}

/** Queues a song's download from a watch URL and returns its job. A video already waiting or downloading keeps its job. */
export function queueSong(url: string): number {
	for (const [id, entry] of songLane.jobs) if (entry.url === url && entry.job.status !== 'done' && entry.job.status !== 'failed') return id;
	const id = ++songLane.lastId;
	songLane.jobs.set(id, { url, job: { status: 'queued' } });
	songLane.queue.push({ id, url });
	pumpSongs();
	return id;
}

/** Stops a song's download, waiting or running, and forgets it. */
export async function stopSong(id: number): Promise<void> {
	songLane.queue = songLane.queue.filter((j) => j.id !== id);
	songLane.jobs.delete(id);
	if (songLane.running?.id === id) await songLane.running.stop();
}

function pumpSongs(): void {
	if (state.held || songLane.running) return;
	const next = songLane.queue.shift();
	if (!next) return;
	const entry = songLane.jobs.get(next.id)!;
	const abort = new AbortController();
	const set = (job: SongJob) => {
		if (songLane.jobs.get(next.id) === entry) entry.job = job;
	};
	const done = downloadSong(library(), next.url, abort.signal, set)
		.then(({ file, existed }) => set({ status: 'done', file, existed }))
		.catch((e) => {
			if (!abort.signal.aborted) set({ status: 'failed', error: e instanceof Error ? e.message : String(e) });
		})
		.finally(() => {
			songLane.running = null;
			pumpSongs();
		});
	songLane.running = {
		id: next.id,
		stop: () => {
			abort.abort();
			return done;
		}
	};
}

/** Stops a reel's render if it is the running job. Its row decides what happens next: a queued reel renders again. */
export async function stopReel(reelId: number): Promise<void> {
	if (state.running?.kind === 'reel' && state.running.id === reelId) await state.stop?.();
}

/**
 * Stops work on a video being deleted: drops its clips' queued exports, and stops the running job
 * if it is the video's proxy or one of those exports.
 */
export async function stopVideoJobs(sourceId: number, clipIds: readonly number[]): Promise<void> {
	const ids = new Set(clipIds);
	state.exportQueue = state.exportQueue.filter((j) => !ids.has(j.clipId));
	for (const id of ids) state.exportState.delete(id);
	const r = state.running;
	if ((r?.kind === 'proxy' && r.id === sourceId) || (r?.kind === 'export' && ids.has(r.id))) await state.stop?.();
}

/** Exports first, then reels, then proxies, each in the order they were asked for. */
function takeNext(lib: Library): Job | null {
	const exp = state.exportQueue.shift();
	if (exp) return { kind: 'export', ...exp };
	const reel = lib.db.select({ id: reels.id }).from(reels).where(eq(reels.status, 'queued')).orderBy(asc(reels.id)).get();
	if (reel) return { kind: 'reel', reelId: reel.id };
	const source = lib.db
		.select()
		.from(sources)
		.where(and(eq(sources.proxyStatus, 'pending'), isNull(sources.missing)))
		.orderBy(asc(sources.id))
		.get();
	return source ? { kind: 'proxy', source } : null;
}

/**
 * Runs the next job of the open library if nothing is running. Safe to call any time. A job
 * keeps the library it started on, so it never writes into one opened later.
 */
export function pump(): void {
	if (state.held || state.running) return;
	const lib = library();
	const job = takeNext(lib);
	if (!job) return;
	const abort = new AbortController();
	const running: Running = { kind: job.kind, id: job.kind === 'proxy' ? job.source.id : job.kind === 'export' ? job.clipId : job.reelId, fraction: 0 };
	state.running = running;
	const work =
		job.kind === 'proxy'
			? runProxy(lib, job.source, abort.signal)
			: job.kind === 'export'
				? runExport(lib, job.clipId, job.mode, abort.signal)
				: renderReel(lib, job.reelId, abort.signal, (fraction, part, parts) => Object.assign(running, { fraction, part, parts }));
	const done = work
		.catch((e) => console.error('clipper job failed', e))
		.finally(() => {
			state.running = null;
			state.stop = null;
			pump();
		});
	state.stop = () => {
		abort.abort();
		return done;
	};
}

/** Holds the queue, drops queued exports, uploads, and songs, and stops what is running. A stopped proxy goes back to pending. */
export async function holdJobs(): Promise<void> {
	state.held = true;
	state.exportQueue = [];
	state.exportState.clear();
	state.uploadQueue = [];
	state.uploads.clear();
	songLane.queue = [];
	songLane.jobs.clear();
	await Promise.all([state.stop?.(), state.uploading?.stop(), songLane.running?.stop()]);
}

export function releaseJobs(): void {
	state.held = false;
	pump();
	pumpUploads();
	pumpSongs();
}

function encoderOrder(): Encoder[] {
	return state.encoder ? [state.encoder, ...ENCODERS.filter((e) => e !== state.encoder)] : [...ENCODERS];
}

async function runProxy(lib: Library, source: Source, signal: AbortSignal): Promise<void> {
	lib.db.update(sources).set({ proxyStatus: 'running', error: null }).where(eq(sources.id, source.id)).run();
	const index = spriteIndex(source.durationS, source.width, source.height);
	const proxy = join(lib.proxy, `${source.id}.mp4`);
	const sprite = join(lib.thumbs, `${source.id}.jpg`);
	const partProxy = join(lib.proxy, `${source.id}.part.mp4`);
	const partSprite = join(lib.thumbs, `${source.id}.part.jpg`);

	const started = performance.now();
	const report = (from: number, span: number) => (f: number) => {
		if (state.running) state.running.fraction = from + f * span;
	};
	let error = '';
	let used: Encoder | null = null;
	for (const encoder of encoderOrder()) {
		const result = await runFfmpeg(proxyArgs({ input: source.path, output: partProxy, encoder }), source.durationS, report(0, 0.97), signal);
		if (result.ok) {
			used = encoder;
			break;
		}
		error = result.error;
		if (signal.aborted) break;
	}
	if (used) {
		state.encoder = used;
		const result = await runFfmpeg(spriteArgs({ proxy: partProxy, output: partSprite, index }), source.durationS, report(0.97, 0.03), signal);
		if (!result.ok) error = result.error;
	}

	if (!used || error) {
		await Promise.all([rm(partProxy, { force: true }), rm(partSprite, { force: true })]);
		const outcome = signal.aborted ? { proxyStatus: 'pending' as const, error: null } : { proxyStatus: 'failed' as const, error };
		lib.db.update(sources).set(outcome).where(eq(sources.id, source.id)).run();
		return;
	}
	await rename(partProxy, proxy);
	await rename(partSprite, sprite);
	await writeFile(join(lib.thumbs, `${source.id}.json`), JSON.stringify(index));
	lib.db.update(sources)
		.set({ proxyStatus: 'ready', proxyPath: proxy, thumbsPath: sprite, thumbsCount: index.count, error: null })
		.where(eq(sources.id, source.id))
		.run();

	const seconds = (performance.now() - started) / 1000;
	console.log(
		`clipper proxy ${source.fileName}: ${formatClock(source.durationS)} of footage in ${seconds.toFixed(1)}s ` +
			`(${(seconds / (source.durationS / 60)).toFixed(2)} s per minute, ${used})`
	);
}

function exportTarget(lib: Library, clipId: number) {
	const clip = lib.db.select().from(clips).where(eq(clips.id, clipId)).get();
	if (!clip) return null;
	const session = lib.db.select().from(sessions).where(eq(sessions.id, clip.sessionId)).get()!;
	const order = sessionSources(session.id);
	const source = order.find((s) => s.id === clip.sourceId)!;
	const all = sessionClips(session.id, order.map((s) => s.id));
	const index = all.findIndex((c) => c.id === clipId);
	const clock = (sourceOffsets(order).get(source.id) ?? 0) + clip.inS;
	const name = exportFileName(index + 1, all.length, clock, all[index].tags, playerNames(all.flatMap((c) => c.tags)));
	return { clip, source, output: join(lib.clips, exportFolder(session), name) };
}

async function runExport(lib: Library, clipId: number, mode: ExportMode, signal: AbortSignal): Promise<void> {
	const target = exportTarget(lib, clipId);
	if (!target) {
		state.exportState.delete(clipId);
		return;
	}
	const { clip, source, output } = target;
	state.exportState.set(clipId, { mode, status: 'running' });
	await mkdir(dirname(output), { recursive: true });
	const part = output.replace(/\.mp4$/, '.part.mp4');
	const encoders = mode === 'copy' ? [encoderOrder()[0]] : encoderOrder();
	let error = 'not run';
	for (const encoder of encoders) {
		const args = exportArgs({ input: source.path, output: part, inS: clip.inS, outS: clip.outS, fps: source.fps, mode, encoder });
		const result = await runFfmpeg(
			args,
			clip.outS - clip.inS,
			(f) => {
				if (state.running) state.running.fraction = f;
			},
			signal
		);
		if (result.ok) {
			error = '';
			break;
		}
		error = result.error;
		if (signal.aborted) break;
	}
	if (error) {
		await rm(part, { force: true });
		if (!signal.aborted) state.exportState.set(clipId, { mode, status: 'failed', error });
		return;
	}
	await rename(part, output);
	const previous = lib.db.select().from(exports).where(eq(exports.clipId, clipId)).all();
	for (const old of previous) {
		if (old.path !== output && old.path.startsWith(lib.clips)) await rm(old.path, { force: true });
	}
	lib.db.transaction((tx) => {
		tx.delete(exports).where(eq(exports.clipId, clipId)).run();
		tx.insert(exports).values({ clipId, path: output, mode }).run();
	});
	state.exportState.set(clipId, { mode, status: 'done' });
}
