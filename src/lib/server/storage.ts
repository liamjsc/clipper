import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

/** The folders of a library that Settings sizes one by one. The rest of its top level is `other`. */
export const STORAGE_PARTS = ['raw', 'proxy', 'reels', 'thumbs'] as const;
export type StoragePart = (typeof STORAGE_PARTS)[number] | 'other';

/** The bytes of every file at or under `path`. A symlink counts as itself, not what it points at. */
async function bytesUnder(path: string): Promise<number> {
	const info = await lstat(path).catch(() => null);
	if (!info?.isDirectory()) return info?.size ?? 0;
	let total = 0;
	for (const name of await readdir(path).catch(() => [] as string[])) total += await bytesUnder(join(path, name));
	return total;
}

/** What each part of the library at `root` takes on disk, in bytes. */
export async function libraryBytes(root: string): Promise<Record<StoragePart, number>> {
	const bytes: Record<StoragePart, number> = { raw: 0, proxy: 0, reels: 0, thumbs: 0, other: 0 };
	for (const name of await readdir(root)) {
		const part = STORAGE_PARTS.find((p) => p === name) ?? 'other';
		bytes[part] += await bytesUnder(join(root, name));
	}
	return bytes;
}
