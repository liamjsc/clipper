import { describe, expect, it } from 'vitest';
import { CAP, emptyHistory, record, redo, undo, type History } from './undo.ts';

const after = (...labels: string[]) => labels.reduce((h: History<string>, l) => record(h, l), emptyHistory<string>());

describe('undo history', () => {
	it('undoes the newest action first, then the one before', () => {
		const first = undo(after('set in', 'set out', 'save clip 1'));
		expect(first?.entry).toBe('save clip 1');
		expect(undo(first!.history)?.entry).toBe('set out');
	});

	it('has nothing to undo or redo when empty', () => {
		expect(undo(emptyHistory())).toBeNull();
		expect(redo(emptyHistory())).toBeNull();
		expect(redo(after('set in'))).toBeNull();
	});

	it('redoes what was undone, nearest first, and lands back where it started', () => {
		const h = after('set in', 'set out', 'save clip 1');
		const twice = undo(undo(h)!.history)!.history;
		const r1 = redo(twice);
		expect(r1?.entry).toBe('set out');
		const r2 = redo(r1!.history);
		expect(r2?.entry).toBe('save clip 1');
		expect(r2!.history).toEqual(h);
	});

	it('drops the redo branch when a new action follows an undo', () => {
		const undone = undo(undo(after('set in', 'set out', 'save clip 1'))!.history)!.history;
		const h = record(undone, 'nudge in');
		expect(redo(h)).toBeNull();
		expect(undo(h)?.entry).toBe('nudge in');
		expect(undo(undo(h)!.history)?.entry).toBe('set in');
	});

	it(`keeps the newest ${CAP} actions`, () => {
		let h = emptyHistory<number>();
		for (let i = 1; i <= CAP + 5; i++) h = record(h, i);
		expect(h.past).toHaveLength(CAP);
		expect(h.past[0]).toBe(6);
		expect(undo(h)?.entry).toBe(CAP + 5);
	});
});
