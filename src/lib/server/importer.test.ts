import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ImportResult } from './importer.ts';
import { listFolders, unclaimed } from './importer.ts';
import { openLibrary } from './library.ts';

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'clipper-importer-'));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

const touch = (...parts: string[]) => {
	const path = join(dir, ...parts);
	mkdirSync(join(path, '..'), { recursive: true });
	writeFileSync(path, '');
	return path;
};

const folder = (path: string, id: number) => ({ id, path, addedAt: '' });

describe('listFolders', () => {
	it('finds videos and their sizes in subfolders at any depth, and skips hidden entries and symlinks to folders', async () => {
		const top = touch('footage', 'GX010001.MP4');
		const nested = touch('footage', '2026-12-17', 'court 2', 'GX010002.MP4');
		touch('footage', '2026-12-17', 'notes.txt');
		touch('footage', '.hidden', 'GX010003.MP4');
		touch('footage', '2026-12-17', '._GX010004.MP4');
		touch('elsewhere', 'GX010005.MP4');
		symlinkSync(join(dir, 'elsewhere'), join(dir, 'footage', 'linked'));
		const failed: ImportResult['failed'] = [];
		const found = await listFolders([folder(join(dir, 'footage'), 7)], failed);
		expect(found.sort((a, b) => a.path.localeCompare(b.path))).toEqual(
			[
				{ path: top, folderId: 7, sizeBytes: 0 },
				{ path: nested, folderId: 7, sizeBytes: 0 }
			].sort((a, b) => a.path.localeCompare(b.path))
		);
		expect(failed).toEqual([]);
	});

	it('lists nothing for a folder that is not there', async () => {
		const failed: ImportResult['failed'] = [];
		expect(await listFolders([folder(join(dir, 'unplugged'), 1)], failed)).toEqual([]);
		expect(failed).toEqual([]);
	});
});

describe('unclaimed', () => {
	it('reports the second of two videos with one name in different subfolders, whatever the case', async () => {
		const lib = openLibrary(join(dir, 'library'));
		try {
			const first = touch('footage', 'night-1', 'GX010001.MP4');
			touch('footage', 'night-2', 'gx010001.mp4');
			const failed: ImportResult['failed'] = [];
			const found = (await listFolders([folder(join(dir, 'footage'), 1)], failed)).sort((a, b) => a.path.localeCompare(b.path));
			expect(unclaimed(lib.db, found, failed)).toEqual([{ path: first, folderId: 1, sizeBytes: 0 }]);
			expect(failed).toEqual([
				{ fileName: 'gx010001.mp4', error: `another video with this name is already in the library, at ${first}` }
			]);
		} finally {
			lib.close();
		}
	});
});
