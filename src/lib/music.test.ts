import { describe, expect, it } from 'vitest';
import { clampMusicStart, isMusicFile, musicFilter, musicSpan, musicType, snapMusicStart, songClock, songs, songTimeAt, songTitle } from './music.ts';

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

describe('songTitle', () => {
	it('drops the extension', () => {
		expect(songTitle('At Night： Live.m4a')).toBe('At Night： Live');
		expect(songTitle('beat.v2.mp3')).toBe('beat.v2');
	});
});

describe('musicFilter', () => {
	it('adds nothing for a song that starts with the reel', () => {
		expect(musicFilter(0)).toBe('');
		expect(musicFilter(1e-7)).toBe('');
	});

	it('delays a late song by whole samples at 48 kHz', () => {
		expect(musicFilter(3)).toBe('adelay=144000S:all=1');
		expect(musicFilter(61 / 30)).toBe('adelay=97600S:all=1');
	});

	it('skips into a song that began before the reel, and stamps it from 0 again', () => {
		expect(musicFilter(-5)).toBe('atrim=start_sample=240000,asetpts=N/SR/TB');
		expect(musicFilter(-12.25)).toBe('atrim=start_sample=588000,asetpts=N/SR/TB');
	});
});

describe('musicSpan', () => {
	it('shows a song longer than the reel once, cut at the reel’s end', () => {
		expect(musicSpan(0, 180, 40)).toEqual({ spans: [{ fromS: 0, toS: 40, play: 0 }], repeats: 0, skippedS: 0 });
		expect(musicSpan(3, 180, 40)).toEqual({ spans: [{ fromS: 3, toS: 40, play: 0 }], repeats: 0, skippedS: 0 });
	});

	it('loops a short song to fill the reel', () => {
		expect(musicSpan(2, 10, 25)).toEqual({
			spans: [
				{ fromS: 2, toS: 12, play: 0 },
				{ fromS: 12, toS: 22, play: 1 },
				{ fromS: 22, toS: 25, play: 2 }
			],
			repeats: 2,
			skippedS: 0
		});
	});

	it('cuts a song that began before the reel at 0, and says how far in the reel opens', () => {
		expect(musicSpan(-4, 10, 15)).toEqual({
			spans: [
				{ fromS: 0, toS: 6, play: 0 },
				{ fromS: 6, toS: 15, play: 1 }
			],
			repeats: 1,
			skippedS: 4
		});
	});

	it('shows nothing for a song with no length, and the whole reel for one whose length is unknown', () => {
		expect(musicSpan(0, 0, 20).spans).toEqual([]);
		expect(musicSpan(-3, Infinity, 20).spans).toEqual([{ fromS: 0, toS: 20, play: 0 }]);
	});
});

describe('clampMusicStart', () => {
	it('keeps the start from a whole song before the reel to just before its end', () => {
		expect(clampMusicStart(-500, 120, 40)).toBeCloseTo(-119.9);
		expect(clampMusicStart(55, 120, 40)).toBeCloseTo(39.9);
		expect(clampMusicStart(-12, 120, 40)).toBe(-12);
		expect(clampMusicStart(5, Infinity, 40)).toBe(5);
	});
});

describe('snapMusicStart', () => {
	const cuts = [2, 6.5, 11.033333];

	it('snaps to the reel’s start or a cut within 6 px', () => {
		expect(snapMusicStart(0.05, cuts, 100)).toBe(0);
		expect(snapMusicStart(6.46, cuts, 100)).toBe(6.5);
		expect(snapMusicStart(11.08, cuts, 100)).toBe(11.033333);
	});

	it('leaves a start further than 6 px from every cut alone', () => {
		expect(snapMusicStart(6.43, cuts, 100)).toBe(6.43);
		expect(snapMusicStart(-0.07, cuts, 100)).toBe(-0.07);
	});

	it('takes the nearest when two are in reach', () => {
		expect(snapMusicStart(2.2, [2, 2.3], 20)).toBe(2.3);
	});
});

describe('songTimeAt', () => {
	it('is silent before the song’s first sample, then counts into the song and loops', () => {
		expect(songTimeAt(1, 3, 10)).toBeNull();
		expect(songTimeAt(4.5, 3, 10)).toBe(1.5);
		expect(songTimeAt(14, 3, 10)).toBe(1);
		expect(songTimeAt(0, -5, 10)).toBe(5);
		expect(songTimeAt(7, -5, 10)).toBe(2);
		expect(songTimeAt(30, 0, Infinity)).toBe(30);
	});
});

describe('songClock', () => {
	it('reads minutes and seconds to a tenth', () => {
		expect(songClock(12)).toBe('0:12.0');
		expect(songClock(65.27)).toBe('1:05.3');
		expect(songClock(0.04)).toBe('0:00.0');
		expect(songClock(599.96)).toBe('10:00.0');
	});
});
