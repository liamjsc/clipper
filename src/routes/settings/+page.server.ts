import { statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { library, PINNED } from '$lib/server/library';
import { listSongs } from '$lib/server/music';
import { connection } from '$lib/server/youtube';
import type { PageServerLoad } from './$types';

/** Where the open library keeps everything, and the space left on its disk. */
export const load: PageServerLoad = async () => {
	const lib = library();
	const disk = await statfs(lib.root);
	return {
		root: lib.root,
		raw: lib.raw,
		pinned: PINNED,
		folders: [
			{ key: 'proxy', path: lib.proxy, what: 'Small copies of each video for smooth scrubbing. clipper makes them again if they go.' },
			{ key: 'thumbs', path: lib.thumbs, what: 'The frame strips on the timeline and the Library’s thumbnails. Made again if they go.' },
			{ key: 'clips', path: lib.clips, what: 'Exported clips, one folder per session.' },
			{ key: 'reels', path: lib.reels, what: 'Rendered highlight videos.' }
		],
		music: { path: lib.music, songs: (await listSongs(lib)).length },
		database: join(lib.root, 'clipper.db'),
		youtube: connection(),
		freeBytes: disk.bavail * disk.bsize,
		diskBytes: disk.blocks * disk.bsize
	};
};
