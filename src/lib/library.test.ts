import { describe, expect, it } from 'vitest';
import { count, matchClips, NO_FILTER, sessionTints } from './library.ts';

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

describe('matchClips', () => {
	const clips = [
		{ id: 1, tags: [{ playerId: 10, actionId: 1 }] },
		{ id: 2, tags: [{ playerId: 11, actionId: 4 }, { playerId: 10, actionId: 2 }] },
		{ id: 3, tags: [{ playerId: null, actionId: 1 }] },
		{ id: 4, tags: [] }
	];
	const ids = (f: Parameters<typeof matchClips>[1]) => matchClips(clips, f).map((c) => c.id);

	it('keeps every clip with no filter', () => {
		expect(ids(NO_FILTER)).toEqual([1, 2, 3, 4]);
	});

	it('keeps clips with a tag for any chosen player', () => {
		expect(ids({ ...NO_FILTER, players: new Set([10]) })).toEqual([1, 2]);
		expect(ids({ ...NO_FILTER, players: new Set([10, 11]) })).toEqual([1, 2]);
	});

	it('needs the chosen player and action on the same tag', () => {
		expect(ids({ ...NO_FILTER, players: new Set([10]), actions: new Set([1]) })).toEqual([1]);
		expect(ids({ ...NO_FILTER, players: new Set([11]), actions: new Set([2]) })).toEqual([]);
		expect(ids({ ...NO_FILTER, actions: new Set([1]) })).toEqual([1, 3]);
	});

	it('keeps only untagged clips when asked', () => {
		expect(ids({ ...NO_FILTER, untagged: true })).toEqual([4]);
	});
});
