import { describe, expect, it } from 'vitest';
import { IDLE, tagInput, tagLabel, type TagStep } from './tags.ts';

describe('tagLabel', () => {
	it('reads like the chip', () => {
		expect(tagLabel({ actionLabel: 'Score', points: 3, playerName: 'Liam' })).toBe('Score 3 · Liam');
		expect(tagLabel({ actionLabel: 'Assist', points: null, playerName: 'Ben' })).toBe('Assist · Ben');
		expect(tagLabel({ actionLabel: 'Block', points: null, playerName: null })).toBe('Block');
	});
});

describe('tag flow', () => {
	const MOVE = 7;
	const SCORE = 1;
	const waiting = (actionId: number): TagStep => ({ kind: 'player', pending: { clipId: 3, actionId } });

	it('an action on the selected clip waits for a player and writes nothing yet', () => {
		expect(tagInput(IDLE, { kind: 'action', actionId: MOVE }, 3)).toEqual({ next: waiting(MOVE), write: null });
	});

	it('with no clip selected, an action does nothing', () => {
		expect(tagInput(IDLE, { kind: 'action', actionId: MOVE }, null)).toEqual({ next: IDLE, write: null });
	});

	it('a player completes the tag, and any digit is a player', () => {
		expect(tagInput(waiting(SCORE), { kind: 'player', playerId: 20 }, 3)).toEqual({
			next: IDLE,
			write: { clipId: 3, actionId: SCORE, playerId: 20 }
		});
	});

	it('Esc saves the tag with no player', () => {
		expect(tagInput(waiting(MOVE), { kind: 'player', playerId: null }, 3)).toEqual({
			next: IDLE,
			write: { clipId: 3, actionId: MOVE, playerId: null }
		});
	});

	it('another action saves the pending tag with no player and starts the next', () => {
		expect(tagInput(waiting(MOVE), { kind: 'action', actionId: SCORE }, 3)).toEqual({
			next: waiting(SCORE),
			write: { clipId: 3, actionId: MOVE, playerId: null }
		});
	});

	it('+ opens the name field for the pending tag, and the new player completes it', () => {
		const naming = tagInput(waiting(MOVE), { kind: 'add' }, 3);
		expect(naming).toEqual({ next: { kind: 'naming', pending: { clipId: 3, actionId: MOVE } }, write: null });
		expect(tagInput(naming.next, { kind: 'player', playerId: 30 }, 3)).toEqual({
			next: IDLE,
			write: { clipId: 3, actionId: MOVE, playerId: 30 }
		});
	});

	it('Esc in the name field goes back to picking a player', () => {
		const naming: TagStep = { kind: 'naming', pending: { clipId: 3, actionId: MOVE } };
		expect(tagInput(naming, { kind: 'back' }, 3)).toEqual({ next: waiting(MOVE), write: null });
	});

	it('+ with nothing pending adds a player and tags nothing', () => {
		const naming = tagInput(IDLE, { kind: 'add' }, null);
		expect(naming.next).toEqual({ kind: 'naming', pending: null });
		expect(tagInput(naming.next, { kind: 'player', playerId: 30 }, null)).toEqual({ next: IDLE, write: null });
		expect(tagInput(naming.next, { kind: 'back' }, null)).toEqual({ next: IDLE, write: null });
	});

	it('a player key with nothing pending does nothing', () => {
		expect(tagInput(IDLE, { kind: 'player', playerId: 20 }, 3)).toEqual({ next: IDLE, write: null });
	});
});
