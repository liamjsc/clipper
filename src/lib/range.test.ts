import { describe, expect, it } from 'vitest';
import { parseRange } from './range.ts';

describe('parseRange', () => {
	it('reads closed, open, and suffix ranges', () => {
		expect(parseRange('bytes=0-1023', 5000)).toEqual({ start: 0, end: 1023 });
		expect(parseRange('bytes=4000-', 5000)).toEqual({ start: 4000, end: 4999 });
		expect(parseRange('bytes=-500', 5000)).toEqual({ start: 4500, end: 4999 });
	});

	it('clamps the end to the file', () => {
		expect(parseRange('bytes=4000-99999', 5000)).toEqual({ start: 4000, end: 4999 });
	});

	it('serves the whole file without a header and rejects bad ranges', () => {
		expect(parseRange(null, 5000)).toBeNull();
		expect(parseRange('bytes=5000-', 5000)).toBe('invalid');
		expect(parseRange('bytes=10-5', 5000)).toBe('invalid');
		expect(parseRange('bytes=0-1,5-9', 5000)).toBe('invalid');
		expect(parseRange('items=0-1', 5000)).toBe('invalid');
	});
});
