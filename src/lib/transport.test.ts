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

	it('K plays at 1x from paused', () => {
		expect(press(['k'])).toEqual({ kind: 'forward', rate: 1 });
	});

	it('K pauses from any motion', () => {
		expect(press(['l', 'l', 'l', 'k'])).toEqual({ kind: 'paused' });
		expect(press(['l', 'k'])).toEqual({ kind: 'paused' });
		expect(press(['j', 'k'])).toEqual({ kind: 'paused' });
		expect(press(['j', 'j', 'j', 'j', 'k'])).toEqual({ kind: 'paused' });
	});

	it('K twice from paused comes back to paused', () => {
		expect(press(['k', 'k'])).toEqual({ kind: 'paused' });
	});
});
