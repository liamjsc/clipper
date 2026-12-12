import { describe, expect, it } from 'vitest';
import { assignLanes, clipName, clipNumbers, firstName, overlaps, sortClips, type NameTag } from './clips.ts';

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

describe('clipName', () => {
	const SCORE = 1;
	const STEAL = 4;
	const MOVE = 7;
	const tag = (clipId: number, actionId: number, actionLabel: string, playerId: number | null, playerName: string | null): NameTag => ({
		clipId,
		actionId,
		actionLabel,
		playerId,
		playerName
	});
	const session = [
		tag(1, SCORE, 'Score', 4, 'dan thompson'),
		tag(2, STEAL, 'Steal', 5, 'Andrew Haviland'),
		tag(3, SCORE, 'Score', 4, 'dan thompson'),
		tag(5, MOVE, 'Move', 7, 'Linh'),
		tag(5, SCORE, 'Score', 6, 'Brian'),
		tag(6, STEAL, 'Steal', null, null),
		tag(6, SCORE, 'Score', 4, 'dan thompson')
	];

	it('is "Clip n" until the clip has a tag', () => {
		expect(clipName({ id: 4, n: 4 }, session)).toBe('Clip 4');
	});

	it('counts that player\'s tags of that action in the session, in clip order', () => {
		expect(clipName({ id: 1, n: 1 }, session)).toBe('Dan Score 1');
		expect(clipName({ id: 2, n: 2 }, session)).toBe('Andrew Steal 1');
		expect(clipName({ id: 3, n: 3 }, session)).toBe('Dan Score 2');
	});

	it('joins several tags with " + "', () => {
		expect(clipName({ id: 5, n: 5 }, session)).toBe('Linh Move 1 + Brian Score 1');
	});

	it('reads a tag with no player as the action alone', () => {
		expect(clipName({ id: 6, n: 6 }, session)).toBe('Steal + Dan Score 3');
	});

	it('counts players by id, so two players with one first name keep separate counts', () => {
		const twoDans = [tag(1, SCORE, 'Score', 4, 'Dan Thompson'), tag(2, SCORE, 'Score', 9, 'Dan Ruiz')];
		expect(clipName({ id: 2, n: 2 }, twoDans)).toBe('Dan Score 1');
	});
});

describe('firstName', () => {
	it('takes the first word and capitalizes it', () => {
		expect(firstName('dan thompson')).toBe('Dan');
		expect(firstName('  Linh ')).toBe('Linh');
		expect(firstName('deShawn')).toBe('DeShawn');
	});
});
