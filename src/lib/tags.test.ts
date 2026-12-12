import { describe, expect, it } from 'vitest';
import { promptAfter, promptKey, tagLabel } from './tags.ts';

describe('tagLabel', () => {
	it('reads like the chip', () => {
		expect(tagLabel({ action: 'score', points: 3, playerName: 'Liam' })).toBe('Score 3 · Liam');
		expect(tagLabel({ action: 'assist', points: null, playerName: 'Ben' })).toBe('Assist · Ben');
		expect(tagLabel({ action: 'block', points: null, playerName: null })).toBe('Block');
		expect(tagLabel({ action: 'score', points: null, playerName: null })).toBe('Score');
	});
});

describe('tag prompt', () => {
	const hotkeys = new Map([
		['1', 10],
		['2', 20]
	]);

	it('S, 3, 1 sets three points then player 1', () => {
		let p = promptAfter('score', 7);
		expect(p).toEqual({ kind: 'points', tagId: 7 });
		const three = promptKey(p, '3', hotkeys);
		expect(three).toEqual({ consumed: true, next: { kind: 'player', tagId: 7 }, patch: { tagId: 7, points: 3 } });
		p = three.next;
		expect(promptKey(p, '1', hotkeys)).toEqual({ consumed: true, next: { kind: 'idle' }, patch: { tagId: 7, playerId: 10 } });
	});

	it('2 means two points while asking for points, and player 2 after', () => {
		expect(promptKey({ kind: 'points', tagId: 7 }, '2', hotkeys).patch).toEqual({ tagId: 7, points: 2 });
		expect(promptKey({ kind: 'player', tagId: 7 }, '2', hotkeys).patch).toEqual({ tagId: 7, playerId: 20 });
	});

	it('a player hotkey while asking for points skips the points', () => {
		expect(promptKey({ kind: 'points', tagId: 7 }, '1', hotkeys)).toEqual({
			consumed: true,
			next: { kind: 'idle' },
			patch: { tagId: 7, playerId: 10 }
		});
	});

	it('non-score actions ask for the player directly', () => {
		expect(promptAfter('assist', 8)).toEqual({ kind: 'player', tagId: 8 });
	});

	it('an unassigned digit waits; any other key closes the prompt and passes through', () => {
		expect(promptKey({ kind: 'player', tagId: 8 }, '7', hotkeys)).toEqual({ consumed: true, next: { kind: 'player', tagId: 8 } });
		expect(promptKey({ kind: 'player', tagId: 8 }, 'l', hotkeys)).toEqual({ consumed: false, next: { kind: 'idle' } });
		expect(promptKey({ kind: 'idle' }, '1', hotkeys).consumed).toBe(false);
	});
});
