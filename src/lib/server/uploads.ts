import { existsSync } from 'node:fs';
import { readdir, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { checkUploads, type Offered, type UploadCheck } from '../upload.ts';
import { db, sources } from './db/index.ts';
import { library } from './library.ts';

/** `checkUploads` against the open library: the sources it has, what is in `raw/`, and the free space on its disk. */
export async function checkLibraryUploads(offered: readonly Offered[]): Promise<UploadCheck> {
	const { raw } = library();
	const known = db()
		.select({ fileName: sources.fileName, sizeBytes: sources.sizeBytes, path: sources.path })
		.from(sources)
		.all()
		.map((s) => ({ fileName: s.fileName, sizeBytes: s.sizeBytes, offline: !existsSync(s.path) }));
	const inRaw = new Map<string, number>();
	for (const name of await readdir(raw).catch(() => [] as string[])) {
		const info = await stat(join(raw, name)).catch(() => null);
		if (info?.isFile()) inRaw.set(name, info.size);
	}
	const fs = await statfs(raw);
	return checkUploads(offered, known, inRaw, fs.bavail * fs.bsize);
}
