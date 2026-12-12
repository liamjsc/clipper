import { describe, expect, it } from 'vitest';
import { promptKey, tagLabel } from './tags.ts';

describe('tagLabel', () => {
	it('reads like the chip', () => {
		expect(tagLabel({ actionLabel: 'Score', points: 3, playerName: 'Liam' })).toBe('Score 3 · Liam');
		expect(tagLabel({ actionLabel: 'Assist', points: null, playerName: 'Ben' })).toBe('Assist · Ben');
		expect(tagLabel({ actionLabel: 'Block', points: null, playerName: null })).toBe('Block');
	});
});

describe('tag prompt', () => {
	const hotkeys = new Map([
		['1', 10],
		['2', 20]
	]);

	it('a player hotkey completes the tag, 2 and 3 included', () => {
		expect(promptKey({ kind: 'player', tagId: 7 }, '2', hotkeys)).toEqual({
			consumed: true,
			next: { kind: 'idle' },
			patch: { tagId: 7, playerId: 20 }
		});
	});

	it('an unassigned digit waits; any other key closes the prompt and passes through', () => {
		expect(promptKey({ kind: 'player', tagId: 8 }, '7', hotkeys)).toEqual({ consumed: true, next: { kind: 'player', tagId: 8 } });
		expect(promptKey({ kind: 'player', tagId: 8 }, 'l', hotkeys)).toEqual({ consumed: false, next: { kind: 'idle' } });
		expect(promptKey({ kind: 'idle' }, '1', hotkeys).consumed).toBe(false);
	});
});
