import { asc } from 'drizzle-orm';
import { existsSync } from 'node:fs';
import { db, folders, sources } from './db/index.ts';
import { library, PINNED, type Tools } from './library.ts';

/** The library's path, the footage folders and single files it reads, and whether ffmpeg is there (`checkTools`). */
export function footageView(tools: Tools) {
	const all = db().select({ id: sources.id, path: sources.path, folderId: sources.folderId, missing: sources.missing }).from(sources).all();
	return {
		library: { root: library().root, pinned: PINNED },
		tools,
		footage: {
			folders: db()
				.select()
				.from(folders)
				.orderBy(asc(folders.id))
				.all()
				.map((f) => ({ ...f, found: existsSync(f.path), files: all.filter((s) => s.folderId === f.id).length })),
			files: all.filter((s) => s.folderId === null && s.missing !== 'removed').map(({ id, path, missing }) => ({ id, path, missing }))
		}
	};
}

export type FootageView = ReturnType<typeof footageView>;
