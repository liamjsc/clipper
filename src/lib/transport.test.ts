import { describe, expect, it } from 'vitest';
import { shuttle, type Transport, type TransportKey } from './transport.ts';

const press = (keys: TransportKey[], from: Transport = { kind: 'paused' }) => keys.reduce(shuttle, from);

describe('shuttle', () => {
	it('L repeated runs 1x, 2x, 4x, 8x and stays at 8x', () => {
		expect(press(['l'])).toEqual({ kind: 'forward', rate: 1 });
		expect(press(['l', 'l', 'l'])).toEqual({ kind: 'forward', rate: 4 });
		expect(press(['l', 'l', 'l', 'l', 'l'])).toEqual({ kind: 'forward', rate: 8 });
	});

	it('J steps the same way backwards and switching direction restarts at 1x', () => {
		expect(press(['j', 'j'])).toEqual({ kind: 'reverse', rate: 2 });
		expect(press(['l', 'l', 'l', 'j'])).toEqual({ kind: 'reverse', rate: 1 });
	});

	it('K stops and Space toggles 1x play', () => {
		expect(press(['l', 'l', 'k'])).toEqual({ kind: 'paused' });
		expect(press(['space'])).toEqual({ kind: 'forward', rate: 1 });
		expect(press(['j', 'space'])).toEqual({ kind: 'paused' });
	});
});
