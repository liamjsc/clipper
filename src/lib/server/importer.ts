import { eq } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { reconcile, toMeasure, type FoundFile, type KnownSource } from '../footage.ts';
import { chapterInfo, isVideoFile, type ChapterInfo } from '../gopro.ts';
import { parseProbe, type Probe } from '../probe.ts';
import { folders, sources, type Db, type Folder } from './db/index.ts';
import { pump } from './jobs.ts';
import { FFPROBE, library } from './library.ts';
import { sessionFor } from './sessions.ts';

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
	).catch((e: { stderr?: string }) => {
		const said = e.stderr?.trim().split('\n').at(-1)?.replace(`${path}: `, '');
		throw said ? new Error(said) : e;
	});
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

/**
 * Video files in each folder and its subfolders, at any depth, with their sizes. Hidden entries and
 * symlinks to folders are skipped. A folder that isn't there (an unplugged drive) lists nothing.
 */
export async function listFolders(all: Folder[], failed: ImportResult['failed']): Promise<FoundFile[]> {
	const found: FoundFile[] = [];
	async function walk(dir: string, folderId: number): Promise<void> {
		for (const entry of await readdir(dir, { withFileTypes: true })) {
			if (entry.name.startsWith('.')) continue;
			const path = join(dir, entry.name);
			if (entry.isDirectory()) {
				await walk(path, folderId).catch((e) => failed.push({ fileName: path, error: message(e) }));
			} else if (isVideoFile(entry.name)) {
				const info = await stat(path).catch(() => null);
				if (info) found.push({ path, folderId, sizeBytes: info.size });
			}
		}
	}
	for (const folder of all) {
		try {
			await walk(folder.path, folder.id);
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== 'ENOENT') failed.push({ fileName: folder.path, error: message(e) });
		}
	}
	return found;
}

/**
 * The files whose name no source has, whatever the case. A file name is a video's key, so each
 * other file is reported in `failed` and never imported.
 */
export function unclaimed<F extends NewFile>(db: Db, files: readonly F[], failed: ImportResult['failed']): F[] {
	const holders = new Map(db.select({ fileName: sources.fileName, path: sources.path }).from(sources).all().map((s) => [s.fileName.toLowerCase(), s.path]));
	return files.filter((f) => {
		const name = basename(f.path);
		const holder = holders.get(name.toLowerCase());
		if (holder === undefined) {
			holders.set(name.toLowerCase(), f.path);
			return true;
		}
		failed.push({ fileName: name, error: `another video with this name is already in the library, at ${holder}` });
		return false;
	});
}

/** Adds probed files as sources, each in the session of the day it was recorded. */
function insertSources(tx: Tx, probed: Probed[]): string[] {
	const added: string[] = [];
	for (const p of probed) {
		const row = tx
			.insert(sources)
			.values({
				sessionId: sessionFor(tx, p.recordedAt),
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
			.onConflictDoNothing()
			.returning({ id: sources.id })
			.get();
		if (row) added.push(p.fileName);
	}
	return added;
}

const knownSources = (db: Db | Tx): KnownSource[] =>
	db
		.select({ id: sources.id, path: sources.path, fileName: sources.fileName, folderId: sources.folderId, missing: sources.missing, sizeBytes: sources.sizeBytes, durationS: sources.durationS })
		.from(sources)
		.all();

/**
 * The length of each found file that may be a source back at a new path but is another size. A
 * file ffprobe can't read is reported in `failed` and left out of what the scan found.
 */
async function measure(known: KnownSource[], found: FoundFile[], failed: ImportResult['failed']) {
	const lengths = new Map<string, number>();
	const unreadable = new Set<string>();
	for (const f of toMeasure(known, found, existsSync)) {
		try {
			lengths.set(f.path, (await probe(f.path)).durationS);
		} catch (e) {
			unreadable.add(f.path);
			failed.push({ fileName: basename(f.path), error: message(e) });
		}
	}
	return { lengths, readable: found.filter((f) => !unreadable.has(f.path)) };
}

async function scan(): Promise<ImportResult> {
	const { db } = library();
	const failed: ImportResult['failed'] = [];
	const listed = await listFolders(db.select().from(folders).all(), failed);
	const known = knownSources(db);
	const { lengths, readable: found } = await measure(known, listed, failed);
	const plan = reconcile(known, found, existsSync, lengths);
	failed.push(...plan.skipped);
	const probed = await probeAll(plan.fresh, failed);

	// Folders may have been removed and sources changed while probing, so read them again before writing.
	const added = db.transaction((tx) => {
		const live = new Set(tx.select({ id: folders.id }).from(folders).all().map((f) => f.id));
		const { changes } = reconcile(knownSources(tx), found.filter((f) => live.has(f.folderId)), existsSync, lengths);
		for (const c of changes) {
			tx.update(sources).set({ path: c.path, folderId: c.folderId, missing: c.missing }).where(eq(sources.id, c.id)).run();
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
	const probed = await probeAll(unclaimed(db, [{ path, folderId: null }], failed), failed);
	if (failed.length) throw new Error(failed[0].error);
	const added = db.transaction((tx) => insertSources(tx, probed)).length > 0;
	pump();
	return added;
}

/**
 * Adds a file just copied into the library's `raw/`, which becomes a footage folder again if it was
 * removed. A copy of a source whose file is not on this disk reattaches that source, as a scan
 * would. A scan that found the file first leaves it imported.
 */
export async function importCopied(path: string): Promise<{ sourceId: number; sessionId: number }> {
	const lib = library();
	lib.db.insert(folders).values({ path: lib.raw }).onConflictDoNothing().run();
	const folder = lib.db.select({ id: folders.id }).from(folders).where(eq(folders.path, lib.raw)).get()!;
	const failed: ImportResult['failed'] = [];
	const probed = await probeAll([{ path, folderId: folder.id }], failed);
	if (failed.length) throw new Error(failed[0].error);
	await importSettled();
	const copied: FoundFile = { path, folderId: folder.id, sizeBytes: probed[0].info.sizeBytes };
	const skipped = lib.db.transaction((tx) => {
		const plan = reconcile(knownSources(tx), [copied], existsSync, new Map([[path, probed[0].info.durationS]]));
		for (const c of plan.changes.filter((c) => c.path === path)) {
			tx.update(sources).set({ path: c.path, folderId: c.folderId, missing: c.missing }).where(eq(sources.id, c.id)).run();
		}
		if (plan.fresh.length) insertSources(tx, probed);
		return plan.skipped;
	});
	pump();
	const source = lib.db.select({ id: sources.id, sessionId: sources.sessionId }).from(sources).where(eq(sources.path, path)).get();
	if (!source) throw new Error(skipped[0]?.error ?? 'another video with this name is already in the library');
	return { sourceId: source.id, sessionId: source.sessionId };
}
