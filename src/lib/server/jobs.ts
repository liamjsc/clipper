import { and, asc, eq, isNull } from 'drizzle-orm';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ExportMode, ExportState } from '../domain.ts';
import { exportFileName, exportFolder } from '../exportName.ts';
import { ENCODERS, exportArgs, proxyArgs, spriteArgs, spriteIndex, type Encoder } from '../ffmpeg.ts';
import { sourceOffsets } from '../sources.ts';
import { formatClock } from '../timecode.ts';
import { clips, exports, reels, sessions, sources, type Source } from './db/index.ts';
import { runFfmpeg } from './ffmpeg-runner.ts';
import { library, type Library } from './library.ts';
import { sessionClips, sessionSources } from './queries.ts';
import { renderReel } from './render.ts';

type Job = { kind: 'proxy'; source: Source } | { kind: 'export'; clipId: number; mode: ExportMode } | { kind: 'reel'; reelId: number };

/** The running job. A reel also says which of its parts is encoding. */
export type Running = { kind: Job['kind']; id: number; fraction: number; part?: number; parts?: number };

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
};

const cache = globalThis as { clipperJobs?: State };
const state: State = (cache.clipperJobs ??= {
	running: null,
	stop: null,
	held: false,
	encoder: null,
	exportQueue: [],
	exportState: new Map()
});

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

/** Holds the queue, drops queued exports, and stops the running job. A stopped proxy goes back to pending. */
export async function holdJobs(): Promise<void> {
	state.held = true;
	state.exportQueue = [];
	state.exportState.clear();
	await state.stop?.();
}

export function releaseJobs(): void {
	state.held = false;
	pump();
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
	const name = exportFileName(index + 1, all.length, clock, all[index].tags);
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
