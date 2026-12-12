import { describe, expect, it } from 'vitest';
import { expandHome, visibleEntries, type Entry } from './browse.ts';

const entry = (name: string, kind: Entry['kind']): Entry => ({ name, path: `/f/${name}`, kind });
const names = (entries: Entry[]) => entries.map((e) => e.name);

describe('visibleEntries', () => {
	const folder = [
		entry('GX010042.MP4', 'file'),
		entry('game 10', 'dir'),
		entry('.Trashes', 'dir'),
		entry('notes.txt', 'file'),
		entry('Game 2', 'dir'),
		entry('clip.mov', 'file'),
		entry('._GX010042.MP4', 'file')
	];

	it('lists only subfolders when picking a folder', () => {
		expect(names(visibleEntries(folder, 'folder'))).toEqual(['Game 2', 'game 10']);
	});

	it('adds video files after the folders when picking a file', () => {
		expect(names(visibleEntries(folder, 'file'))).toEqual(['Game 2', 'game 10', 'clip.mov', 'GX010042.MP4']);
	});
});

describe('expandHome', () => {
	it('expands a leading ~ only', () => {
		expect(expandHome('~', '/Users/me')).toBe('/Users/me');
		expect(expandHome('~/Movies', '/Users/me')).toBe('/Users/me/Movies');
		expect(expandHome('/tmp/~x', '/Users/me')).toBe('/tmp/~x');
		expect(expandHome('~bob/x', '/Users/me')).toBe('~bob/x');
	});
});
