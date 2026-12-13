import { describe, expect, it } from 'vitest';
import { dateName, isSessionDate, sessionDate, sessionLabel, sessionName, shortDate, typedName, videoUrl } from './sessions.ts';

const local = (month: number, day: number, hour: number, minute = 0) => new Date(2026, month - 1, day, hour, minute).toISOString();

describe('sessionDate', () => {
	it('is the local date of the recording', () => {
		expect(sessionDate(local(7, 9, 20, 53))).toBe('2026-07-09');
		expect(sessionDate(local(12, 11, 13, 18))).toBe('2026-12-11');
	});

	it('counts the hours before 4 am toward the day before', () => {
		expect(sessionDate(local(7, 10, 0, 30))).toBe('2026-07-09');
		expect(sessionDate(local(7, 10, 3, 59))).toBe('2026-07-09');
		expect(sessionDate(local(7, 10, 4, 0))).toBe('2026-07-10');
		expect(sessionDate(local(1, 1, 1, 0))).toBe('2025-12-31');
	});
});

describe('sessionName', () => {
	it('writes the date out with its weekday until someone names the session', () => {
		expect(dateName('2026-07-09')).toBe('Thursday, July 9, 2026');
		expect(sessionName({ name: null, date: '2026-12-06' })).toBe('Sunday, December 6, 2026');
		expect(sessionName({ name: 'Second run', date: '2026-12-06' })).toBe('Second run');
	});

	it('stores no name for an empty one or the date’s own', () => {
		expect(typedName('  Second run ', '2026-07-09')).toBe('Second run');
		expect(typedName('  ', '2026-07-09')).toBeNull();
		expect(typedName('Thursday, July 9, 2026', '2026-07-09')).toBeNull();
	});
});

describe('isSessionDate', () => {
	it('takes real dates only', () => {
		expect(isSessionDate('2026-07-09')).toBe(true);
		expect(isSessionDate('2026-02-30')).toBe(false);
		expect(isSessionDate('3')).toBe(false);
		expect(isSessionDate('2026-7-9')).toBe(false);
	});
});

describe('videoUrl', () => {
	it('keys the editor by file name', () => {
		expect(videoUrl('GX010092.MP4')).toBe('/videos/GX010092.MP4');
		expect(videoUrl('GX010092.MP4', 3)).toBe('/videos/GX010092.MP4?clip=3');
		expect(videoUrl('run #2.mov')).toBe('/videos/run%20%232.mov');
	});
});

describe('sessionLabel', () => {
	it('is the short date, then the gym when the session has one', () => {
		expect(shortDate('2026-12-11')).toBe('Fri Dec 11');
		expect(sessionLabel({ date: '2026-12-11', gym: 'Magnuson Rec Center' })).toBe('Fri Dec 11 · Magnuson Rec Center');
		expect(sessionLabel({ date: '2026-07-09', gym: null })).toBe('Thu Jul 9');
	});
});
