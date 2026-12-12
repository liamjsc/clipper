import { describe, expect, it } from 'vitest';
import { nextByte, parseUpload, uploadDescription, videoResource, youtubeState } from './youtube.ts';

describe('youtubeState', () => {
	const client = { clientId: 'id', clientSecret: 'secret' };

	it('walks from no file to connected, and shows only the channel', () => {
		expect(youtubeState(null, { youtube: { ...client, refreshToken: 'r' } })).toEqual({ kind: 'unavailable' });
		expect(youtubeState('/s.json', {})).toEqual({ kind: 'unconfigured' });
		expect(youtubeState('/s.json', { youtube: client })).toEqual({ kind: 'configured' });
		expect(youtubeState('/s.json', { youtube: { ...client, refreshToken: 'r', channelTitle: 'Liam S' } })).toEqual({ kind: 'connected', channel: 'Liam S' });
	});
});

describe('parseUpload', () => {
	it('trims the title and description and checks privacy', () => {
		expect(parseUpload({ title: ' Thursday run ', description: ' Players: Dan \n', privacy: 'unlisted' })).toEqual({ title: 'Thursday run', description: 'Players: Dan', privacy: 'unlisted' });
	});

	it('refuses what YouTube would', () => {
		expect(parseUpload({ title: '', privacy: 'unlisted' })).toEqual({ error: 'The video needs a title' });
		expect(parseUpload({ title: 'x'.repeat(101), privacy: 'unlisted' })).toEqual({ error: 'YouTube titles are at most 100 characters' });
		expect(parseUpload({ title: 'a', description: 'é'.repeat(2501), privacy: 'unlisted' })).toEqual({ error: 'YouTube descriptions are at most 5,000 bytes' });
		expect(parseUpload({ title: '<b>run</b>', privacy: 'unlisted' })).toEqual({ error: 'YouTube refuses < and > in titles and descriptions' });
		expect(parseUpload({ title: 'run', privacy: 'friends' })).toEqual({ error: 'Privacy is private, unlisted, public' });
	});
});

describe('uploadDescription', () => {
	it('names the sessions and the players, sorted', () => {
		expect(uploadDescription({ sessions: ['Thursday, July 9, 2026'], players: ['Linh', 'aaron', 'Brian', 'Linh'] })).toBe(
			'Highlights from Thursday, July 9, 2026.\n\nPlayers: aaron, Brian, Linh'
		);
		expect(uploadDescription({ sessions: ['Thursday run', 'Friday, December 11, 2026'], players: [] })).toBe('Highlights from Thursday run and Friday, December 11, 2026.');
		expect(uploadDescription({ sessions: [], players: [] })).toBe('');
	});
});

describe('videoResource', () => {
	it('asks for the privacy chosen, in Sports, not made for kids', () => {
		expect(videoResource({ title: 't', description: 'd', privacy: 'unlisted' })).toEqual({
			snippet: { title: 't', description: 'd', categoryId: '17' },
			status: { privacyStatus: 'unlisted', selfDeclaredMadeForKids: false }
		});
	});
});

describe('nextByte', () => {
	it('resumes after the last byte YouTube has', () => {
		expect(nextByte('bytes=0-524287')).toBe(524288);
		expect(nextByte(null)).toBe(0);
		expect(nextByte('garbage')).toBe(0);
	});
});
