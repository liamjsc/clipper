import { count, eq } from 'drizzle-orm';
import { statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { sources } from '$lib/server/db/index';
import { library, PINNED } from '$lib/server/library';
import { listSongs } from '$lib/server/music';
import { libraryBytes } from '$lib/server/storage';
import { connection } from '$lib/server/youtube';
import { LATEST_RELEASE_API, updateCheck, type UpdateCheck } from '$lib/updates';
import { version } from '../../../package.json';
import type { Actions, PageServerLoad } from './$types';

/** Where the open library keeps everything, what each part takes, and the space left on its disk. */
export const load: PageServerLoad = async () => {
	const lib = library();
	const [disk, storage] = await Promise.all([statfs(lib.root), libraryBytes(lib.root)]);
	return {
		root: lib.root,
		raw: lib.raw,
		pinned: PINNED,
		folders: [
			{ key: 'proxy', path: lib.proxy, what: 'Small copies of each video for smooth scrubbing. clipper makes them again if they go.' },
			{ key: 'thumbs', path: lib.thumbs, what: 'The frame strips on the timeline and the videos’ thumbnails. Made again if they go.' },
			{ key: 'clips', path: lib.clips, what: 'Exported clips, one folder per session.' },
			{ key: 'reels', path: lib.reels, what: 'Rendered highlight videos.' }
		],
		music: { path: lib.music, songs: (await listSongs(lib)).length },
		database: join(lib.root, 'clipper.db'),
		youtube: connection(),
		storage,
		offline: lib.db.select({ n: count() }).from(sources).where(eq(sources.missing, 'gone')).get()?.n ?? 0,
		freeBytes: disk.bavail * disk.bsize,
		diskBytes: disk.blocks * disk.bsize,
		version
	};
};

export const actions: Actions = {
	/** Compares this build's version with the newest release on GitHub. */
	updates: async (): Promise<{ update: UpdateCheck }> => {
		const res = await fetch(LATEST_RELEASE_API, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'clipper' } }).catch(() => null);
		if (!res) return { update: { kind: 'failed', reason: 'Can’t reach GitHub. Check the internet connection.' } };
		if (!res.ok) return { update: { kind: 'failed', reason: `GitHub didn’t show the newest release (${res.status}).` } };
		return { update: updateCheck(await res.json(), version) };
	}
};
