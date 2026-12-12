import { describe, expect, it } from 'vitest';
import { chapterInfo, isVideoFile } from './gopro.ts';

describe('chapterInfo', () => {
	it('reads chapter and clip number from GoPro names', () => {
		expect(chapterInfo('GX010042.MP4')).toEqual({ chapterGroup: '0042', chapterIndex: 1, isGoPro: true });
		expect(chapterInfo('GX020042.MP4')).toEqual({ chapterGroup: '0042', chapterIndex: 2, isGoPro: true });
		expect(chapterInfo('GH031234.mp4')).toEqual({ chapterGroup: '1234', chapterIndex: 3, isGoPro: true });
	});

	it('treats anything else as its own one-chapter group', () => {
		expect(chapterInfo('IMG_0042.MOV')).toEqual({ chapterGroup: 'IMG_0042', chapterIndex: 1, isGoPro: false });
		expect(chapterInfo('GX0100421.MP4')).toEqual({ chapterGroup: 'GX0100421', chapterIndex: 1, isGoPro: false });
		expect(chapterInfo('GL010042.LRV').isGoPro).toBe(false);
	});
});

describe('isVideoFile', () => {
	it('accepts mp4 and mov in any case', () => {
		expect(isVideoFile('GX010042.MP4')).toBe(true);
		expect(isVideoFile('clip.mov')).toBe(true);
	});

	it('skips hidden files, AppleDouble files, and GoPro sidecars', () => {
		expect(isVideoFile('._GX010042.MP4')).toBe(false);
		expect(isVideoFile('.DS_Store')).toBe(false);
		expect(isVideoFile('GL010042.LRV')).toBe(false);
		expect(isVideoFile('GX010042.THM')).toBe(false);
	});
});
