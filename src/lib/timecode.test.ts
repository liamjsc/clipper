import { describe, expect, it } from 'vitest';
import {
	formatClock,
	formatTimecode,
	frameContaining,
	frameStart,
	seekTime,
	toFrame
} from './timecode.ts';

describe('formatTimecode', () => {
	it('matches the burned-in ffmpeg timecode at 60 fps', () => {
		expect(formatTimecode(0, 60)).toBe('00:00.00');
		expect(formatTimecode(91, 60)).toBe('00:01.31');
		expect(formatTimecode(60 * 75 - 1, 60)).toBe('01:14.59');
	});

	it('counts frames within each second at 59.94 fps', () => {
		expect(formatTimecode(59, 60000 / 1001)).toBe('00:00.59');
		expect(formatTimecode(60, 60000 / 1001)).toBe('00:01.00');
	});

	it('adds hours past an hour', () => {
		expect(formatTimecode(3600 * 30 + 15, 30)).toBe('1:00:00.15');
	});
});

describe('frame round trips', () => {
	it('stored seconds map back to the same frame at common rates', () => {
		for (const fps of [24, 25, 30, 30000 / 1001, 60, 60000 / 1001, 120, 240]) {
			for (let f = 0; f < 5000; f += 7) {
				expect(toFrame(frameStart(f, fps), fps)).toBe(f);
				expect(frameContaining(seekTime(f, fps), fps)).toBe(f);
			}
		}
	});

	it('frameContaining floors a mid-frame time', () => {
		expect(frameContaining(1.52, 60)).toBe(91);
		expect(frameContaining(91 / 60, 60)).toBe(91);
	});
});

describe('formatClock', () => {
	it('drops fractions and adds hours when needed', () => {
		expect(formatClock(72.9)).toBe('01:12');
		expect(formatClock(3725)).toBe('1:02:05');
	});
});
