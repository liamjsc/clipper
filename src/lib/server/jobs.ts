import { asc, eq } from 'drizzle-orm';
import { rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ENCODERS, proxyArgs, spriteArgs, spriteIndex, type Encoder } from '../ffmpeg.ts';
import { formatClock } from '../timecode.ts';
import { db, sources, type Source } from './db/index.ts';
import { runFfmpeg } from './ffmpeg-runner.ts';
import { paths } from './library.ts';

type Job = { kind: 'proxy'; source: Source };

export type Running = { kind: Job['kind']; id: number; fraction: number };

type State = {
	started: boolean;
	running: Running | null;
	encoder: Encoder | null;
};

const cache = globalThis as { clipperJobs?: State };
const state: State = (cache.clipperJobs ??= { started: false, running: null, encoder: null });

/** Starts the queue once per process. A job that was running when the server died runs again. */
export function startJobs(): void {
	if (state.started) return;
	state.started = true;
	db.update(sources).set({ proxyStatus: 'pending' }).where(eq(sources.proxyStatus, 'running')).run();
	pump();
}

export function running(): Running | null {
	return state.running;
}

function takeNext(): Job | null {
	const source = db
		.select()
		.from(sources)
		.where(eq(sources.proxyStatus, 'pending'))
		.orderBy(asc(sources.id))
		.get();
	return source ? { kind: 'proxy', source } : null;
}

/** Runs the next job if nothing is running. Safe to call any time. */
export function pump(): void {
	if (state.running) return;
	const job = takeNext();
	if (!job) return;
	state.running = { kind: job.kind, id: job.source.id, fraction: 0 };
	runProxy(job.source)
		.catch((e) => console.error('clipper job failed', e))
		.finally(() => {
			state.running = null;
			pump();
		});
}

function encoderOrder(): Encoder[] {
	return state.encoder ? [state.encoder, ...ENCODERS.filter((e) => e !== state.encoder)] : [...ENCODERS];
}

async function runProxy(source: Source): Promise<void> {
	db.update(sources).set({ proxyStatus: 'running', error: null }).where(eq(sources.id, source.id)).run();
	const index = spriteIndex(source.durationS, source.width, source.height);
	const proxy = join(paths.proxy, `${source.id}.mp4`);
	const sprite = join(paths.thumbs, `${source.id}.jpg`);
	const partProxy = join(paths.proxy, `${source.id}.part.mp4`);
	const partSprite = join(paths.thumbs, `${source.id}.part.jpg`);

	const started = performance.now();
	const report = (from: number, span: number) => (f: number) => {
		if (state.running) state.running.fraction = from + f * span;
	};
	let error = '';
	let used: Encoder | null = null;
	for (const encoder of encoderOrder()) {
		const result = await runFfmpeg(proxyArgs({ input: source.path, output: partProxy, encoder }), source.durationS, report(0, 0.97));
		if (result.ok) {
			used = encoder;
			break;
		}
		error = result.error;
	}
	if (used) {
		state.encoder = used;
		const result = await runFfmpeg(spriteArgs({ proxy: partProxy, output: partSprite, index }), source.durationS, report(0.97, 0.03));
		if (!result.ok) error = result.error;
	}

	if (!used || error) {
		await Promise.all([rm(partProxy, { force: true }), rm(partSprite, { force: true })]);
		db.update(sources).set({ proxyStatus: 'failed', error }).where(eq(sources.id, source.id)).run();
		return;
	}
	await rename(partProxy, proxy);
	await rename(partSprite, sprite);
	await writeFile(join(paths.thumbs, `${source.id}.json`), JSON.stringify(index));
	db.update(sources)
		.set({ proxyStatus: 'ready', proxyPath: proxy, thumbsPath: sprite, thumbsCount: index.count, error: null })
		.where(eq(sources.id, source.id))
		.run();

	const seconds = (performance.now() - started) / 1000;
	console.log(
		`clipper proxy ${source.fileName}: ${formatClock(source.durationS)} of footage in ${seconds.toFixed(1)}s ` +
			`(${(seconds / (source.durationS / 60)).toFixed(2)} s per minute, ${used})`
	);
}
