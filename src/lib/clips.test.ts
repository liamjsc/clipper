import { describe, expect, it } from 'vitest';
import { assignLanes, chipLabel, clipActions, clipName, clipNumbers, clipTitle, firstName, overlaps, playerNames, sortClips, type NameTag } from './clips.ts';

const clip = (id: number, sourceId: number, inS: number, outS: number) => ({ id, sourceId, inS, outS });

describe('clipNumbers', () => {
	it('counts each video’s clips from 1', () => {
		const inSession = sortClips([clip(7, 2, 5, 9), clip(3, 1, 40, 45), clip(9, 1, 10, 14), clip(4, 2, 1, 3)], [1, 2]);
		expect([...clipNumbers(inSession)]).toEqual([
			[9, 1],
			[3, 2],
			[4, 1],
			[7, 2]
		]);
	});
});

describe('overlaps', () => {
	it('is true only for shared time in the same source', () => {
		expect(overlaps(clip(1, 1, 0, 10), clip(2, 1, 9, 20))).toBe(true);
		expect(overlaps(clip(1, 1, 0, 10), clip(2, 1, 10, 20))).toBe(false);
		expect(overlaps(clip(1, 1, 0, 10), clip(2, 2, 5, 8))).toBe(false);
	});
});

describe('sortClips', () => {
	it('orders by source position, then in point, then id', () => {
		const clips = [clip(1, 4, 5, 9), clip(2, 3, 30, 40), clip(3, 3, 2, 6), clip(4, 3, 2, 8)];
		expect(sortClips(clips, [3, 4]).map((c) => c.id)).toEqual([3, 4, 2, 1]);
	});
});

describe('assignLanes', () => {
	it('stacks overlapping clips and reuses freed lanes', () => {
		const lanes = assignLanes([clip(1, 1, 0, 10), clip(2, 1, 5, 15), clip(3, 1, 10, 12), clip(4, 1, 16, 20)]);
		expect([...lanes]).toEqual([
			[1, 0],
			[2, 1],
			[3, 0],
			[4, 0]
		]);
	});
});

describe('clip names', () => {
	const tag = (actionLabel: string, player: [number, string] | null = null): NameTag => ({
		actionLabel,
		playerId: player?.[0] ?? null,
		playerName: player?.[1] ?? null
	});
	const LINH: [number, string] = [1, 'Linh'];
	const JOHN: [number, string] = [2, 'John T'];
	const DAN: [number, string] = [3, 'dan thompson'];
	const ANDREW: [number, string] = [4, 'Andrew Haviland'];
	const ROB: [number, string] = [5, 'Rob'];
	const LIAM: [number, string] = [6, 'Liam'];

	it('titles a clip by its players in tag order, joined with commas', () => {
		expect(clipTitle([tag('Dribble', DAN), tag('Steal', ANDREW)], 3)).toBe('Dan, Andrew');
	});

	it('reads an assist and a score as passer → scorer, whichever was tagged first', () => {
		expect(clipTitle([tag('Assist', LINH), tag('Score', JOHN)], 1)).toBe('Linh → John');
		expect(clipTitle([tag('Score', LIAM), tag('Assist', ROB)], 1)).toBe('Rob → Liam');
		expect(clipTitle([tag('Assist', LINH), tag('Score', JOHN), tag('Dribble', DAN)], 1)).toBe('Linh → John, Dan');
	});

	it('names a player once, and leaves out tags with no player', () => {
		expect(clipTitle([tag('Score', LIAM), tag('Free throw', LIAM)], 2)).toBe('Liam');
		expect(clipTitle([tag('Score'), tag('Steal', ANDREW)], 2)).toBe('Andrew');
	});

	it('is "Clip n" when no tag has a player', () => {
		expect(clipTitle([], 4)).toBe('Clip 4');
		expect(clipTitle([tag('Score')], 4)).toBe('Clip 4');
	});

	it('lists each action once, in tag order', () => {
		expect(clipActions([tag('Assist', LINH), tag('Score', JOHN)])).toBe('Assist, Score');
		expect(clipActions([tag('Score', LIAM), tag('Score', ROB), tag('Free throw')])).toBe('Score, Free throw');
		expect(clipActions([])).toBe('');
	});

	it('writes the one-line name as title · actions', () => {
		expect(clipName([tag('Assist', LINH), tag('Score', JOHN)], 1)).toBe('Linh → John · Assist, Score');
		expect(clipName([tag('Score')], 4)).toBe('Clip 4 · Score');
		expect(clipName([], 4)).toBe('Clip 4');
	});

	it('uses the names it is given, so a session tells its players apart everywhere', () => {
		const session = [tag('Score', [7, 'Dan Ruiz']), tag('Assist', DAN), tag('Score', LINH)];
		const names = playerNames(session);
		expect(clipTitle(session.slice(1), 2, names)).toBe('Dan T → Linh');
		expect(chipLabel(session[1], names)).toBe('Assist · Dan T');
	});
});

describe('playerNames', () => {
	const names = (...people: [number, string][]) => {
		const named = playerNames(people.map(([id, name]) => ({ actionLabel: 'Score', playerId: id, playerName: name })));
		return people.map(([id]) => named.get(id));
	};

	it('calls each player by first name', () => {
		expect(names([1, 'Linh'], [2, 'andrew haviland'])).toEqual(['Linh', 'Andrew']);
	});

	it('adds the next initial when two players share a first name', () => {
		expect(names([1, 'Dan Thompson'], [2, 'dan ruiz'], [3, 'Daniel'])).toEqual(['Dan T', 'Dan R', 'Daniel']);
		expect(names([1, 'Dan'], [2, 'Dan Thompson'])).toEqual(['Dan', 'Dan T']);
	});

	it('falls back to the whole name when the initial is shared too', () => {
		expect(names([1, 'Dan Thompson'], [2, 'Dan Taylor'])).toEqual(['Dan Thompson', 'Dan Taylor']);
	});
});

describe('chipLabel', () => {
	it('is the action and the player as titles call them', () => {
		const names = new Map([[4, 'Andrew']]);
		expect(chipLabel({ actionLabel: 'Steal', playerId: 4, playerName: 'Andrew Haviland' }, names)).toBe('Steal · Andrew');
		expect(chipLabel({ actionLabel: 'Block', playerId: null, playerName: null }, names)).toBe('Block');
		expect(chipLabel({ actionLabel: 'Score', points: 3, playerId: 4, playerName: 'Andrew Haviland' }, names)).toBe('Score 3 · Andrew');
	});
});

describe('firstName', () => {
	it('takes the first word and capitalizes it', () => {
		expect(firstName('dan thompson')).toBe('Dan');
		expect(firstName('  Linh ')).toBe('Linh');
		expect(firstName('deShawn')).toBe('DeShawn');
	});
});
