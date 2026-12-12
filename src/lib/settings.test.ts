import { describe, expect, it } from 'vitest';
import { parseSettings, startingLibrary } from './settings.ts';

describe('parseSettings', () => {
	it('reads an absolute library path', () => {
		expect(parseSettings('{"library":"/Volumes/Footage/Clipper"}')).toEqual({ library: '/Volumes/Footage/Clipper' });
	});

	it('ignores a missing, broken, or relative setting', () => {
		expect(parseSettings(null)).toEqual({});
		expect(parseSettings('{"library":')).toEqual({});
		expect(parseSettings('null')).toEqual({});
		expect(parseSettings('{"library":42}')).toEqual({});
		expect(parseSettings('{"library":"Clipper"}')).toEqual({});
	});
});

describe('startingLibrary', () => {
	it('prefers CLIPPER_LIBRARY, then the saved choice, then ~/Clipper', () => {
		expect(startingLibrary('/tmp/lib', { library: '/Volumes/X' }, '/Users/me')).toBe('/tmp/lib');
		expect(startingLibrary(undefined, { library: '/Volumes/X' }, '/Users/me')).toBe('/Volumes/X');
		expect(startingLibrary('', {}, '/Users/me')).toBe('/Users/me/Clipper');
	});
});
