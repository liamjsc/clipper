import { eq } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { reconcile, type FoundFile } from '../footage.ts';
import { gameDate, pickGame } from '../games.ts';
import { chapterInfo, isVideoFile, type ChapterInfo } from '../gopro.ts';
import { parseProbe, type Probe } from '../probe.ts';
import { folders, games, sources, type Db, type Folder } from './db/index.ts';
import { pump } from './jobs.ts';
import { FFPROBE, library } from './library.ts';

const run = promisify(execFile);

export type ImportResult = { added: string[]; failed: { fileName: string; error: string }[] };

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type NewFile = { path: string; folderId: number | null };
type Probed = NewFile & { fileName: string; info: Probe; recordedAt: string; chapter: ChapterInfo };

const message = (e: unknown) => (e instanceof Error ? e.message.split('\n')[0] : String(e));

async function probe(path: string): Promise<Probe> {
	const { stdout } = await run(
		FFPROBE,
		['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path],
		{ maxBuffer: 16 * 1024 * 1024 }
	);
	return parseProbe(JSON.parse(stdout));
}

async function probeAll(files: NewFile[], failed: ImportResult['failed']): Promise<Probed[]> {
	const probed: Probed[] = [];
	for (const file of files) {
		const fileName = basename(file.path);
		try {
			const info = await probe(file.path);
			const recordedAt = info.recordedAt ?? (await stat(file.path)).mtime.toISOString();
			probed.push({ ...file, fileName, info, recordedAt, chapter: chapterInfo(fileName) });
		} catch (e) {
			failed.push({ fileName, error: message(e) });
		}
	}
	return probed.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.fileName.localeCompare(b.fileName));
}

/** Video files at the top level of each folder. A folder that isn't there (an unplugged drive) lists nothing. */
async function listFolders(all: Folder[], failed: ImportResult['failed']): Promise<FoundFile[]> {
	const found: FoundFile[] = [];
	for (const folder of all) {
		try {
			for (const entry of await readdir(folder.path, { withFileTypes: true })) {
				if (!entry.isDirectory() && isVideoFile(entry.name)) found.push({ path: join(folder.path, entry.name), folderId: folder.id });
			}
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== 'ENOENT') failed.push({ fileName: folder.path, error: message(e) });
		}
	}
	return found;
}

/** Adds probed files as sources. Each joins the game with a source recorded within 3 hours, or starts a new one. */
function insertSources(tx: Tx, probed: Probed[]): string[] {
	const dated = tx.select({ gameId: sources.gameId, recordedAt: sources.recordedAt }).from(sources).all();
	const added: string[] = [];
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
				folderId: p.folderId,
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
	return added;
}

async function scan(): Promise<ImportResult> {
	const { db } = library();
	const failed: ImportResult['failed'] = [];
	const found = await listFolders(db.select().from(folders).all(), failed);
	const known = new Set(db.select({ path: sources.path }).from(sources).all().map((s) => s.path));
	const probed = await probeAll(found.filter((f) => !known.has(f.path)), failed);

	// Folders may have been removed while probing, so read them again before writing.
	const added = db.transaction((tx) => {
		const live = new Set(tx.select({ id: folders.id }).from(folders).all().map((f) => f.id));
		const current = tx
			.select({ id: sources.id, path: sources.path, folderId: sources.folderId, missing: sources.missing })
			.from(sources)
			.all();
		for (const c of reconcile(current, found.filter((f) => live.has(f.folderId)), existsSync)) {
			tx.update(sources).set({ folderId: c.folderId, missing: c.missing }).where(eq(sources.id, c.id)).run();
		}
		return insertSources(tx, probed.filter((p) => p.folderId !== null && live.has(p.folderId)));
	});
	pump();
	return { added, failed };
}

const state = globalThis as { clipperImport?: Promise<ImportResult> };

/**
 * Scans every footage folder, imports new videos, and marks what went missing or came back, then
 * starts the queue for any proxy that is now due. Concurrent callers share one scan.
 */
export function importFootage(): Promise<ImportResult> {
	state.clipperImport ??= scan().finally(() => {
		state.clipperImport = undefined;
	});
	return state.clipperImport;
}

/** Resolves once no scan is running. */
export async function importSettled(): Promise<void> {
	await state.clipperImport?.catch(() => undefined);
}

/**
 * Adds one video file on its own, read where it is. Returns false if clipper already has it, after
 * clearing its missing flag, since the caller checked that the file exists.
 */
export async function importFile(path: string): Promise<boolean> {
	const { db } = library();
	const known = db.select().from(sources).where(eq(sources.path, path)).get();
	if (known) {
		if (known.missing) db.update(sources).set({ missing: null }).where(eq(sources.id, known.id)).run();
		pump();
		return false;
	}
	const failed: ImportResult['failed'] = [];
	const probed = await probeAll([{ path, folderId: null }], failed);
	if (failed.length) throw new Error(failed[0].error);
	const added = db.transaction((tx) => insertSources(tx, probed)).length > 0;
	pump();
	return added;
}
