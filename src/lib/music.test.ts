import { describe, expect, it } from 'vitest';
import { isMusicFile, musicType, songs } from './music.ts';

describe('isMusicFile', () => {
	it('takes mp3, m4a, wav, and aac files whatever the case', () => {
		expect(['a.mp3', 'B.M4A', 'c d.wav', 'e.aac'].every(isMusicFile)).toBe(true);
	});

	it('refuses other files, paths, and hidden files', () => {
		expect(isMusicFile('song.flac')).toBe(false);
		expect(isMusicFile('mp3')).toBe(false);
		expect(isMusicFile('.mp3')).toBe(false);
		expect(isMusicFile('.song.mp3.part')).toBe(false);
		expect(isMusicFile('../song.mp3')).toBe(false);
		expect(isMusicFile('dir/song.mp3')).toBe(false);
		expect(isMusicFile('')).toBe(false);
	});
});

describe('songs', () => {
	it('lists only songs, sorted by name', () => {
		expect(songs(['b.mp3', '.DS_Store', 'A.wav', 'notes.txt', 'c.m4a'])).toEqual(['A.wav', 'b.mp3', 'c.m4a']);
	});
});

describe('musicType', () => {
	it('streams each kind with its type', () => {
		expect(musicType('a.MP3')).toBe('audio/mpeg');
		expect(musicType('a.m4a')).toBe('audio/mp4');
	});
});
