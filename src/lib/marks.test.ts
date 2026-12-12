import { describe, expect, it } from 'vitest';
import { isRange, markIn, markOut, NO_MARKS, nudge } from './marks.ts';

const fps = 60;

describe('markOut', () => {
	it('with no in, puts the in 8 seconds earlier', () => {
		expect(markOut(NO_MARKS, 1000, fps)).toEqual({ in: 520, out: 1000 });
	});

	it('clamps the pre-roll at the start of the file', () => {
		expect(markOut(NO_MARKS, 100, fps)).toEqual({ in: 0, out: 100 });
	});

	it('keeps an earlier in', () => {
		expect(markOut({ in: 900, out: null }, 1000, fps)).toEqual({ in: 900, out: 1000 });
	});

	it('treats an in after the out like no in', () => {
		expect(markOut({ in: 1200, out: null }, 1000, fps)).toEqual({ in: 520, out: 1000 });
	});
});

describe('markIn', () => {
	it('pressed after O keeps both marks', () => {
		const marks = markIn(markOut(NO_MARKS, 1000, fps), 700);
		expect(marks).toEqual({ in: 700, out: 1000 });
		expect(isRange(marks)).toBe(true);
	});

	it('drops an out that would end before the new in', () => {
		expect(markIn({ in: 100, out: 200 }, 200)).toEqual({ in: 200, out: null });
	});
});

describe('nudge', () => {
	const marks = { in: 100, out: 200 };

	it('moves the mark nearest the playhead by one frame', () => {
		expect(nudge(marks, 110, -1, 5000)).toEqual({ marks: { in: 99, out: 200 }, moved: 'in' });
		expect(nudge(marks, 190, 1, 5000)).toEqual({ marks: { in: 100, out: 201 }, moved: 'out' });
	});

	it('never crosses the marks or leaves the file', () => {
		expect(nudge({ in: 100, out: 101 }, 100, 1, 5000).marks).toEqual({ in: 100, out: 101 });
		expect(nudge({ in: 0, out: 50 }, 0, -1, 5000).marks).toEqual({ in: 0, out: 50 });
		expect(nudge({ in: 10, out: 5000 }, 5000, 1, 5000).marks).toEqual({ in: 10, out: 5000 });
	});

	it('moves the only mark set, and nothing when none is', () => {
		expect(nudge({ in: 40, out: null }, 900, 1, 5000).moved).toBe('in');
		expect(nudge(NO_MARKS, 900, 1, 5000).moved).toBeNull();
	});
});
