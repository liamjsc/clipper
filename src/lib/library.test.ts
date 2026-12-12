import { describe, expect, it } from 'vitest';
import { count, dayTints, matchClips, NO_FILTER } from './library.ts';

describe('count', () => {
	it('says one or many', () => {
		expect(count(1, 'clip')).toBe('1 clip');
		expect(count(0, 'clip')).toBe('0 clips');
	});
});

describe('dayTints', () => {
	it('counts tints from the oldest date, so neighbours differ', () => {
		const tints = dayTints(['2026-12-11', '2026-07-09', '2026-12-06']);
		expect([...tints]).toEqual([
			['2026-07-09', 0],
			['2026-12-06', 1],
			['2026-12-11', 2]
		]);
	});

	it('keeps older dates’ tints when a newer one arrives, and wraps after five', () => {
		const dates = ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05'];
		expect(dayTints([...dates, '2026-01-06']).get('2026-01-06')).toBe(0);
		expect(dayTints([...dates, '2026-01-06']).get('2026-01-05')).toBe(dayTints(dates).get('2026-01-05'));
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
