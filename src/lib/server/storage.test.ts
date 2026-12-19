import { lstatSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { libraryBytes } from './storage.ts';

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'clipper-storage-'));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

const write = (bytes: number, ...parts: string[]) => {
	const path = join(dir, ...parts);
	mkdirSync(join(path, '..'), { recursive: true });
	writeFileSync(path, Buffer.alloc(bytes));
};

describe('libraryBytes', () => {
	it('adds up raw/, proxy/, reels/, and thumbs/ at any depth, and everything else at the top level together', async () => {
		write(100, 'library', 'raw', 'GX010097.mp4');
		write(50, 'library', 'raw', '2026-12-17', 'court 2', 'GX010098.mp4');
		write(30, 'library', 'proxy', '1.mp4');
		write(20, 'library', 'reels', 'night-20261218.mp4');
		write(5, 'library', 'thumbs', '1.jpg');
		write(7, 'library', 'clipper.db');
		write(9, 'library', 'clips', '2026-12-11', '03-10-52.mp4');
		write(1000, 'elsewhere', 'big.mp4');
		symlinkSync(join(dir, 'elsewhere'), join(dir, 'library', 'raw', 'linked'));
		const link = lstatSync(join(dir, 'library', 'raw', 'linked')).size;
		expect(await libraryBytes(join(dir, 'library'))).toEqual({ raw: 150 + link, proxy: 30, reels: 20, thumbs: 5, other: 16 });
	});
});
