import { describe, expect, it } from 'vitest';
import { rulerStep, rulerTicks } from './ruler.ts';
import { stripSegments, timeOfX } from './timeline.ts';

describe('rulerStep', () => {
	it('picks the finest interval that keeps ticks 72 px apart', () => {
		expect(rulerStep(10, 1000)).toBe(1);
		expect(rulerStep(62, 1288)).toBe(5);
		expect(rulerStep(90, 1000)).toBe(10);
		expect(rulerStep(600, 1000)).toBe(60);
	});

	it('stops at an hour', () => {
		expect(rulerStep(100_000, 500)).toBe(3600);
	});
});

describe('rulerTicks', () => {
	it('ticks every interval from 0 to before the end, where the strip draws each moment', () => {
		const { segments } = stripSegments([10, 20, 30], 0, 600, 44);
		expect(rulerTicks(segments)).toEqual([
			{ x: 0, label: '00:00' },
			{ x: 100, label: '00:10' },
			{ x: 200, label: '00:20' },
			{ x: 300, label: '00:30' },
			{ x: 400, label: '00:40' },
			{ x: 500, label: '00:50' }
		]);
	});

	it('spaces the ticks for the part of the strip that packs the most seconds into a pixel', () => {
		const { segments } = stripSegments([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 100], 0, 1000, 44);
		const ticks = rulerTicks(segments);
		expect(ticks.map((t) => t.label)).toEqual(['00:00', '00:15', '00:30', '00:45', '01:00', '01:15', '01:30', '01:45']);
		ticks.forEach((t, i) => expect(timeOfX(segments, t.x)).toBeCloseTo(i * 15, 9));
		for (let i = 1; i < ticks.length; i++) expect(ticks[i].x - ticks[i - 1].x).toBeGreaterThanOrEqual(72);
	});

	it('has no ticks with nothing laid out', () => {
		expect(rulerTicks([])).toEqual([]);
		expect(rulerTicks(stripSegments([], 2, 0, 44).segments)).toEqual([]);
	});
});
