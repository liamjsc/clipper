import { describe, expect, it } from 'vitest';
import { count, sessionTints } from './library.ts';

describe('count', () => {
	it('says one or many', () => {
		expect(count(1, 'clip')).toBe('1 clip');
		expect(count(0, 'clip')).toBe('0 clips');
	});
});

describe('sessionTints', () => {
	it('counts tints from the oldest session, so neighbours differ, two on one day included', () => {
		const tints = sessionTints([
			{ id: 3, date: '2026-12-11' },
			{ id: 1, date: '2026-07-09' },
			{ id: 2, date: '2026-12-06' },
			{ id: 7, date: '2026-12-11' }
		]);
		expect([...tints]).toEqual([
			[1, 0],
			[2, 1],
			[3, 2],
			[7, 3]
		]);
	});

	it('keeps older sessions’ tints when a newer one arrives, and wraps after five', () => {
		const five = [1, 2, 3, 4, 5].map((id) => ({ id, date: `2026-01-0${id}` }));
		const six = [...five, { id: 6, date: '2026-01-06' }];
		expect(sessionTints(six).get(6)).toBe(0);
		expect(sessionTints(six).get(5)).toBe(sessionTints(five).get(5));
	});
});
