import { execFile } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { isMusicFile, songs, type Song } from '../music.ts';
import { FFPROBE, type Library } from './library.ts';

const run = promisify(execFile);

/** The songs in the library's music folder, by file name. */
export async function listSongs(lib: Library): Promise<string[]> {
	return songs(await readdir(lib.music).catch(() => []));
}

/** The path of a song in the music folder, or null for a name that isn't one. */
export function songPath(lib: Library, name: string): string | null {
	return isMusicFile(name) ? join(lib.music, name) : null;
}

/** Each library's song lengths, by file name, size, and modified time, so a song is probed once until it changes. */
const lengths = new WeakMap<Library, Map<string, Promise<number | null>>>();

async function probeLength(path: string): Promise<number | null> {
	const { stdout } = await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]).catch(() => ({ stdout: '' }));
	const s = Number(stdout.trim());
	return s > 0 ? s : null;
}

/** The songs in the music folder with their lengths, or null where ffprobe can't read one. */
export async function listSongLengths(lib: Library): Promise<Song[]> {
	const known = lengths.get(lib) ?? new Map<string, Promise<number | null>>();
	lengths.set(lib, known);
	return Promise.all(
		(await listSongs(lib)).map(async (name): Promise<Song> => {
			const path = join(lib.music, name);
			const st = await stat(path).catch(() => null);
			if (!st) return { name, durationS: null };
			const key = `${name}\n${st.size}\n${st.mtimeMs}`;
			if (!known.has(key)) known.set(key, probeLength(path));
			return { name, durationS: await known.get(key)! };
		})
	);
}
