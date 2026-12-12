import { describe, expect, it } from 'vitest';
import { chapterGroups, orderSources, sourceOffsets } from './sources.ts';

const at = (min: number) => new Date(Date.UTC(2026, 11, 6, 18, min)).toISOString();
const sources = [
	{ id: 3, chapterGroup: '0043', chapterIndex: 1, recordedAt: at(40), durationS: 300 },
	{ id: 2, chapterGroup: '0042', chapterIndex: 2, recordedAt: at(0), durationS: 62 },
	{ id: 1, chapterGroup: '0042', chapterIndex: 1, recordedAt: at(0), durationS: 75 }
];

describe('chapterGroups', () => {
	it('orders recordings by start time and chapters by index', () => {
		const groups = chapterGroups(sources);
		expect(groups.map((g) => g.key)).toEqual(['0042', '0043']);
		expect(groups[0].chapters.map((c) => c.id)).toEqual([1, 2]);
		expect(groups[0].durationS).toBe(137);
		expect(orderSources(sources).map((s) => s.id)).toEqual([1, 2, 3]);
	});
});

describe('sourceOffsets', () => {
	it('chains chapters back to back and places later recordings by their start time', () => {
		const offsets = sourceOffsets(sources);
		expect(offsets.get(1)).toBe(0);
		expect(offsets.get(2)).toBe(75);
		expect(offsets.get(3)).toBe(40 * 60);
	});
});
