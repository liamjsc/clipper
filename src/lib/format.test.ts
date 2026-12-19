import { describe, expect, it } from 'vitest';
import { formatGB } from './format.ts';

describe('formatGB', () => {
	it('shows a tenth of a GB from 1 GB up, a hundredth below, and says when it is less than that', () => {
		expect(formatGB(16_640_000_000)).toBe('16.6 GB');
		expect(formatGB(1e9)).toBe('1.0 GB');
		expect(formatGB(420_000_000)).toBe('0.42 GB');
		expect(formatGB(4_000_000)).toBe('< 0.01 GB');
		expect(formatGB(0)).toBe('0 GB');
	});
});
