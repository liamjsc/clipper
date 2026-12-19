import { describe, expect, it } from 'vitest';
import { parseSettings, settingsPath, startingLibrary, withoutRetired } from './settings.ts';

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

describe('withoutRetired', () => {
	it('drops the Scoreboard preset and keeps every other key, unknown ones included', () => {
		const rect = { x: 0.5, y: 0, w: 0.25, h: 0.25 };
		const raw = { library: '/L', youtube: { clientId: 'id', clientSecret: 's' }, crop: { scoreboard: { '/L': rect } }, later: 1 };
		expect(withoutRetired(raw)).toEqual({ library: '/L', youtube: { clientId: 'id', clientSecret: 's' }, later: 1 });
		expect(withoutRetired({ library: '/L' })).toEqual({ library: '/L' });
	});
});

describe('parseSettings for YouTube', () => {
	it('keeps a client with its token and channel, and the library beside them', () => {
		const text = JSON.stringify({ library: '/L', youtube: { clientId: 'id', clientSecret: 'secret', refreshToken: 'r', channelTitle: 'Liam' } });
		expect(parseSettings(text)).toEqual({ library: '/L', youtube: { clientId: 'id', clientSecret: 'secret', refreshToken: 'r', channelTitle: 'Liam' } });
	});

	it('drops a client missing its ID or secret, and empty or odd fields', () => {
		expect(parseSettings('{"youtube":{"clientId":"id"}}')).toEqual({});
		expect(parseSettings('{"youtube":{"clientId":"id","clientSecret":""}}')).toEqual({});
		expect(parseSettings('{"youtube":{"clientId":"id","clientSecret":"s","refreshToken":7,"channelTitle":""}}')).toEqual({ youtube: { clientId: 'id', clientSecret: 's' } });
		expect(parseSettings('{"youtube":"yes"}')).toEqual({});
	});
});

describe('settingsPath', () => {
	it('takes CLIPPER_SETTINGS, else Application Support, and none for a pinned library without one', () => {
		expect(settingsPath({ CLIPPER_SETTINGS: '/tmp/s.json', CLIPPER_LIBRARY: '/tmp/lib' }, '/Users/me')).toBe('/tmp/s.json');
		expect(settingsPath({}, '/Users/me')).toBe('/Users/me/Library/Application Support/clipper/settings.json');
		expect(settingsPath({ CLIPPER_LIBRARY: '/tmp/lib' }, '/Users/me')).toBeNull();
	});
});

describe('startingLibrary', () => {
	it('prefers CLIPPER_LIBRARY, then the saved choice, then ~/Clipper', () => {
		expect(startingLibrary('/tmp/lib', { library: '/Volumes/X' }, '/Users/me')).toBe('/tmp/lib');
		expect(startingLibrary(undefined, { library: '/Volumes/X' }, '/Users/me')).toBe('/Volumes/X');
		expect(startingLibrary('', {}, '/Users/me')).toBe('/Users/me/Clipper');
	});
});
