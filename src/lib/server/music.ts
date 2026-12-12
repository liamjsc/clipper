import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { isMusicFile, songs } from '../music.ts';
import type { Library } from './library.ts';

/** The songs in the library's music folder, by file name. */
export async function listSongs(lib: Library): Promise<string[]> {
	return songs(await readdir(lib.music).catch(() => []));
}

/** The path of a song in the music folder, or null for a name that isn't one. */
export function songPath(lib: Library, name: string): string | null {
	return isMusicFile(name) ? join(lib.music, name) : null;
}
