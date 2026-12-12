import { execFile } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gameDate, pickGame } from '../games.ts';
import { chapterInfo, isVideoFile, type ChapterInfo } from '../gopro.ts';
import { parseProbe, type Probe } from '../probe.ts';
import { games, sources } from './db/index.ts';
import { FFPROBE, library } from './library.ts';

const run = promisify(execFile);

export type ImportResult = { added: string[]; failed: { fileName: string; error: string }[] };

async function probe(path: string): Promise<Probe> {
	const { stdout } = await run(
		FFPROBE,
		['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path],
		{ maxBuffer: 16 * 1024 * 1024 }
	);
	return parseProbe(JSON.parse(stdout));
}

async function scan(): Promise<ImportResult> {
	const { db, raw } = library();
	const known = new Set(db.select({ path: sources.path }).from(sources).all().map((s) => s.path));
	const names = (await readdir(raw)).filter(isVideoFile).sort();
	const fresh = names.filter((n) => !known.has(join(raw, n)));

	const failed: ImportResult['failed'] = [];
	const probed: { fileName: string; path: string; info: Probe; recordedAt: string; chapter: ChapterInfo }[] = [];
	for (const fileName of fresh) {
		const path = join(raw, fileName);
		try {
			const info = await probe(path);
			const recordedAt = info.recordedAt ?? (await stat(path)).mtime.toISOString();
			probed.push({ fileName, path, info, recordedAt, chapter: chapterInfo(fileName) });
		} catch (e) {
			failed.push({ fileName, error: e instanceof Error ? e.message.split('\n')[0] : String(e) });
		}
	}
	probed.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.fileName.localeCompare(b.fileName));

	const dated = db.select({ gameId: sources.gameId, recordedAt: sources.recordedAt }).from(sources).all();
	const added: string[] = [];
	db.transaction((tx) => {
		for (const p of probed) {
			let gameId = pickGame(p.recordedAt, dated);
			if (gameId === null) {
				const date = gameDate(p.recordedAt);
				gameId = tx.insert(games).values({ date, name: date }).returning({ id: games.id }).get().id;
			}
			const row = tx
				.insert(sources)
				.values({
					gameId,
					path: p.path,
					fileName: p.fileName,
					chapterGroup: p.chapter.chapterGroup,
					chapterIndex: p.chapter.chapterIndex,
					durationS: p.info.durationS,
					fps: p.info.fps,
					width: p.info.width,
					height: p.info.height,
					codec: p.info.codec,
					sizeBytes: p.info.sizeBytes,
					recordedAt: p.recordedAt
				})
				.onConflictDoNothing({ target: sources.path })
				.returning({ id: sources.id })
				.get();
			if (row) {
				dated.push({ gameId, recordedAt: p.recordedAt });
				added.push(p.fileName);
			}
		}
	});
	return { added, failed };
}

const state = globalThis as { clipperImport?: Promise<ImportResult> };

/** Imports every new video in raw/. Concurrent callers share one scan. */
export function importRaw(): Promise<ImportResult> {
	state.clipperImport ??= scan().finally(() => {
		state.clipperImport = undefined;
	});
	return state.clipperImport;
}

/** Resolves once no scan is running. */
export async function importSettled(): Promise<void> {
	await state.clipperImport?.catch(() => undefined);
}
