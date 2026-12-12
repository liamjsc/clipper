import { describe, expect, it } from 'vitest';
import { localDate, pickSession, sessionName } from './sessions.ts';

describe('pickSession', () => {
	const known = [
		{ sessionId: 1, recordedAt: '2026-12-06T18:00:00.000Z' },
		{ sessionId: 1, recordedAt: '2026-12-06T18:20:00.000Z' },
		{ sessionId: 2, recordedAt: '2026-12-08T19:00:00.000Z' }
	];

	it('joins the session of a source recorded within 3 hours', () => {
		expect(pickSession('2026-12-06T21:10:00.000Z', known)).toBe(1);
		expect(pickSession('2026-12-08T16:00:00.000Z', known)).toBe(2);
	});

	it('starts a new session past the 3 hour gap', () => {
		expect(pickSession('2026-12-06T21:20:01.000Z', known)).toBeNull();
		expect(pickSession('2026-12-07T12:00:00.000Z', [])).toBeNull();
	});

	it('picks the nearest session when two are in range', () => {
		const close = [
			{ sessionId: 1, recordedAt: '2026-12-06T18:00:00.000Z' },
			{ sessionId: 2, recordedAt: '2026-12-06T20:00:00.000Z' }
		];
		expect(pickSession('2026-12-06T19:30:00.000Z', close)).toBe(2);
	});
});

describe('localDate', () => {
	it('uses the local date of the instant', () => {
		const lateRun = new Date(2026, 6, 9, 20, 53);
		expect(localDate(lateRun.toISOString())).toBe('2026-07-09');
	});
});

describe('sessionName', () => {
	const at = (day: number, hour: number, minute = 0) => new Date(2026, 6, day, hour, minute).toISOString();

	it('names the weekday and the part of the day', () => {
		expect(sessionName(at(9, 20, 53))).toBe('Thursday night run');
		expect(sessionName(at(12, 9, 30))).toBe('Sunday morning run');
		expect(sessionName(at(10, 13, 28))).toBe('Friday afternoon run');
	});

	it('starts the night at 6 pm and the afternoon at noon', () => {
		expect(sessionName(at(9, 17, 59))).toBe('Thursday afternoon run');
		expect(sessionName(at(9, 18, 0))).toBe('Thursday night run');
		expect(sessionName(at(9, 11, 59))).toBe('Thursday morning run');
		expect(sessionName(at(9, 12, 0))).toBe('Thursday afternoon run');
	});
});
