import { describe, expect, it } from 'vitest';
import { IDLE, rankPlayers, scoreFlow, tagInput, tagLabel, type TagStep } from './tags.ts';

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

describe('assist and score', () => {
	const SCORE = 1;
	const ASSIST = 2;
	const STEAL = 4;
	const FLOW = { assist: ASSIST, score: SCORE };
	const DAN = 10;
	const BEN = 8;
	const assisting: TagStep = { kind: 'player', pending: { clipId: 3, actionId: ASSIST } };
	const scorer: TagStep = { kind: 'scorer', pending: { clipId: 3, actionId: SCORE } };

	it('A, passer, scorer writes the assist, then the score', () => {
		const passed = tagInput(assisting, { kind: 'player', playerId: DAN }, 3, FLOW);
		expect(passed).toEqual({ next: scorer, write: { clipId: 3, actionId: ASSIST, playerId: DAN } });
		expect(tagInput(passed.next, { kind: 'player', playerId: BEN }, 3, FLOW)).toEqual({
			next: IDLE,
			write: { clipId: 3, actionId: SCORE, playerId: BEN }
		});
	});

	it('Esc or a click elsewhere skips the scorer and leaves the lone assist', () => {
		expect(tagInput(scorer, { kind: 'player', playerId: null }, 3, FLOW)).toEqual({ next: IDLE, write: null });
	});

	it('an action key skips the scorer and starts that action', () => {
		expect(tagInput(scorer, { kind: 'action', actionId: STEAL }, 3, FLOW)).toEqual({
			next: { kind: 'player', pending: { clipId: 3, actionId: STEAL } },
			write: null
		});
	});

	it('an assist with no passer, or with no flow, asks for no scorer', () => {
		expect(tagInput(assisting, { kind: 'player', playerId: null }, 3, FLOW).next).toEqual(IDLE);
		expect(tagInput(assisting, { kind: 'player', playerId: DAN }, 3, null).next).toEqual(IDLE);
		expect(tagInput({ kind: 'player', pending: { clipId: 3, actionId: STEAL } }, { kind: 'player', playerId: DAN }, 3, FLOW).next).toEqual(IDLE);
	});

	it('+ adds a new scorer, and Esc in the name field goes back to the scorer step', () => {
		const naming = tagInput(scorer, { kind: 'add' }, 3, FLOW);
		expect(naming.next).toEqual({ kind: 'naming', pending: { clipId: 3, actionId: SCORE }, scorer: true });
		expect(tagInput(naming.next, { kind: 'back' }, 3, FLOW)).toEqual({ next: scorer, write: null });
		expect(tagInput(naming.next, { kind: 'player', playerId: 30 }, 3, FLOW)).toEqual({
			next: IDLE,
			write: { clipId: 3, actionId: SCORE, playerId: 30 }
		});
	});

	it('a passer added with + also asks for the scorer', () => {
		const naming = tagInput(assisting, { kind: 'add' }, 3, FLOW);
		expect(tagInput(naming.next, { kind: 'player', playerId: 30 }, 3, FLOW).next).toEqual(scorer);
	});

	it('finds Assist and Score by label', () => {
		expect(scoreFlow([{ id: 1, label: 'Score' }, { id: 2, label: 'assist' }])).toEqual(FLOW);
		expect(scoreFlow([{ id: 1, label: 'Score' }])).toBeNull();
	});
});

describe('rankPlayers', () => {
	const LINH = { id: 14, name: 'Linh' };
	const BRIAN = { id: 13, name: 'Brian' };
	const DAN = { id: 10, name: 'dan thompson' };
	const ABE = { id: 30, name: 'Abe Brown' };
	const ABRAM = { id: 31, name: 'Abram' };
	const DAVE = { id: 32, name: 'Dave' };
	const players = [LINH, BRIAN, DAN, ABE, ABRAM, DAVE];
	const names = (query: string, recent: number[] = []) => rankPlayers(query, players, recent).map((p) => p.name);

	it('ranks the first name, then the last name, then anywhere, whatever the recency', () => {
		expect(names('br', [ABRAM.id, ABE.id, BRIAN.id])).toEqual(['Brian', 'Abe Brown', 'Abram']);
	});

	it('breaks ties by recency, then by name', () => {
		expect(names('d')).toEqual(['dan thompson', 'Dave']);
		expect(names('d', [DAVE.id])).toEqual(['Dave', 'dan thompson']);
		expect(names('a', [ABRAM.id])).toEqual(['Abram', 'Abe Brown', 'Brian', 'dan thompson', 'Dave']);
	});

	it('lists everyone for an empty query, recently tagged first and the rest by name', () => {
		expect(names('  ', [LINH.id, DAN.id])).toEqual(['Linh', 'dan thompson', 'Abe Brown', 'Abram', 'Brian', 'Dave']);
	});

	it('matches whatever the case, and a typed space against the whole name', () => {
		expect(names('LI')).toEqual(['Linh']);
		expect(names('dan t')).toEqual(['dan thompson']);
		expect(names('th')).toEqual(['dan thompson']);
	});

	it('matches a player with no last name by first name or anywhere, never as a last name', () => {
		expect(names('linh')).toEqual(['Linh']);
		expect(names('nh')).toEqual(['Linh']);
		expect(rankPlayers('in', [LINH, { id: 40, name: 'Al Inman' }], [LINH.id]).map((p) => p.name)).toEqual(['Al Inman', 'Linh']);
	});

	it('matches nobody for a name nobody has', () => {
		expect(names('zed')).toEqual([]);
	});
});
