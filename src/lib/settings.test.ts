import { describe, expect, it } from 'vitest';
import { parseSettings, settingsPath, startingLibrary } from './settings.ts';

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

describe('parseSettings for the scoreboard', () => {
	it('keeps a scoreboard rect for each library folder', () => {
		const rect = { x: 0.5, y: 0, w: 0.25, h: 0.25 };
		expect(parseSettings(JSON.stringify({ crop: { scoreboard: { '/A': rect, '/B': { ...rect, x: 0 } } } }))).toEqual({ crop: { scoreboard: { '/A': rect, '/B': { ...rect, x: 0 } } } });
	});

	it('drops a rect it can’t read and a folder that isn’t absolute', () => {
		const rect = { x: 0.5, y: 0, w: 0.25, h: 0.25 };
		expect(parseSettings(JSON.stringify({ crop: { scoreboard: { '/A': { x: 0.9, y: 0, w: 0.5, h: 0.5 }, B: rect } } }))).toEqual({});
		expect(parseSettings(JSON.stringify({ crop: { scoreboard: { '/A': rect, '/C': 'top' } } }))).toEqual({ crop: { scoreboard: { '/A': rect } } });
		expect(parseSettings('{"crop":7}')).toEqual({});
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
