import { eq } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { promisify } from 'node:util';
import { clips, sessions, sources } from './db/index.ts';
import { stopVideoJobs } from './jobs.ts';
import { library } from './library.ts';
import { noteLostLines } from './reels.ts';
import { dropEmptySessions } from './sessions.ts';

const run = promisify(execFile);

/** macOS 15 and later ship it. It trashes the way Finder does, so Put Back works. */
const TRASH = '/usr/bin/trash';

/** Moves a file to the Trash: with `trash` where macOS has it, or else by moving it into `~/.Trash`. */
async function moveToTrash(path: string): Promise<void> {
	try {
		if (existsSync(TRASH)) {
			await run(TRASH, [path]);
			return;
		}
		const ext = extname(path);
		const stem = basename(path, ext);
		let target = join(homedir(), '.Trash', basename(path));
		for (let n = 2; existsSync(target); n++) target = join(homedir(), '.Trash', `${stem} ${n}${ext}`);
		await rename(path, target);
	} catch (e) {
		const reason = (e as { stderr?: string }).stderr?.trim() || (e instanceof Error ? e.message : String(e));
		throw new Error(`Couldn't move ${basename(path)} to the Trash, so nothing was deleted: ${reason}`);
	}
}

/**
 * Deletes a video. Its file goes to the Trash first, so a file that can't be moved leaves
 * everything as it was. Then its row goes, and foreign keys take its clips, their tags, export
 * rows, and reel snapshot rows with it; its session goes if no videos are left; and its proxy and
 * sprite are deleted. Exported clip files and rendered reels stay. Returns the session's id if
 * the session is still there, or null when there is no such video.
 */
export async function deleteVideo(sourceId: number): Promise<{ fileName: string; session: number | null } | null> {
	const lib = library();
	const source = lib.db.select().from(sources).where(eq(sources.id, sourceId)).get();
	if (!source) return null;
	if (existsSync(source.path)) await moveToTrash(source.path);
	const clipIds = lib.db.select({ id: clips.id }).from(clips).where(eq(clips.sourceId, sourceId)).all().map((c) => c.id);
	const session = lib.db.transaction((tx) => {
		noteLostLines(tx, clipIds);
		tx.delete(sources).where(eq(sources.id, sourceId)).run();
		dropEmptySessions(tx);
		return tx.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, source.sessionId)).get()?.id ?? null;
	});
	await stopVideoJobs(sourceId, clipIds);
	await Promise.all([join(lib.proxy, `${sourceId}.mp4`), join(lib.thumbs, `${sourceId}.jpg`), join(lib.thumbs, `${sourceId}.json`)].map((f) => rm(f, { force: true })));
	return { fileName: source.fileName, session };
}
