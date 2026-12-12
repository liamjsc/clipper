import { describe, expect, it } from 'vitest';
import { gameDate, pickGame } from './games.ts';

describe('pickGame', () => {
	const known = [
		{ gameId: 1, recordedAt: '2026-12-06T18:00:00.000Z' },
		{ gameId: 1, recordedAt: '2026-12-06T18:20:00.000Z' },
		{ gameId: 2, recordedAt: '2026-12-08T19:00:00.000Z' }
	];

	it('joins the game of a source recorded within 3 hours', () => {
		expect(pickGame('2026-12-06T21:10:00.000Z', known)).toBe(1);
		expect(pickGame('2026-12-08T16:00:00.000Z', known)).toBe(2);
	});

	it('starts a new game past the 3 hour gap', () => {
		expect(pickGame('2026-12-06T21:20:01.000Z', known)).toBeNull();
		expect(pickGame('2026-12-07T12:00:00.000Z', [])).toBeNull();
	});

	it('picks the nearest game when two are in range', () => {
		const close = [
			{ gameId: 1, recordedAt: '2026-12-06T18:00:00.000Z' },
			{ gameId: 2, recordedAt: '2026-12-06T20:00:00.000Z' }
		];
		expect(pickGame('2026-12-06T19:30:00.000Z', close)).toBe(2);
	});
});

describe('gameDate', () => {
	it('uses the local date of the instant', () => {
		const lateGame = new Date(2026, 6, 9, 20, 53);
		expect(gameDate(lateGame.toISOString())).toBe('2026-07-09');
	});
});
