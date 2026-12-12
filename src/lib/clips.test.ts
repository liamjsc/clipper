import { describe, expect, it } from 'vitest';
import { assignLanes, overlaps, sortClips } from './clips.ts';

const clip = (id: number, sourceId: number, inS: number, outS: number) => ({ id, sourceId, inS, outS });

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
