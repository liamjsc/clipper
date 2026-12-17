import { describe, expect, it } from 'vitest';
import { lineAt, lineLength, lineStarts, moveLine, parseLines, reelTimeOf, removeLine, timelineDuration, trimLine, type Line } from './timeline.ts';

const NTSC = 30000 / 1001;
const gopro = { durationS: 75, fps: 60 };
const long = { durationS: 1317.783133, fps: NTSC };

const a: Line = { clipId: 1, inS: 9, outS: 14.5 };
const b: Line = { clipId: 2, inS: 29.5, outS: 34.25 };
const c: Line = { clipId: 3, inS: 0, outS: 1 };
const ids = (ls: readonly Line[]) => ls.map((l) => l.clipId);

describe('trimLine', () => {
	it('moves an end to the nearest frame start', () => {
		expect(trimLine(a, 'in', 8.009, gopro)).toEqual({ clipId: 1, inS: 8.017, outS: 14.5 });
		expect(trimLine(a, 'out', 20.001, gopro)).toEqual({ clipId: 1, inS: 9, outS: 20 });
		const t = trimLine({ clipId: 4, inS: 262.095, outS: 270.036 }, 'in', 263, long);
		expect(t.inS).toBe(262.996);
		expect(Math.abs(t.inS * NTSC - Math.round(t.inS * NTSC))).toBeLessThan(0.05);
	});

	it('keeps the line inside its file', () => {
		expect(trimLine(a, 'in', -3, gopro).inS).toBe(0);
		expect(trimLine(a, 'out', 99, gopro).outS).toBe(75);
		expect(trimLine({ clipId: 4, inS: 1316, outS: 1317 }, 'out', 1400, long).outS).toBe(1317.783);
	});

	it('keeps at least one frame', () => {
		expect(trimLine(a, 'in', 14.5, gopro)).toEqual({ clipId: 1, inS: 14.483, outS: 14.5 });
		expect(trimLine(a, 'in', 30, gopro).inS).toBe(14.483);
		expect(trimLine(a, 'out', 2, gopro)).toEqual({ clipId: 1, inS: 9, outS: 9.017 });
	});

	it('keeps what else the line carries', () => {
		expect(trimLine({ ...a, note: 'x' }, 'out', 13, gopro)).toEqual({ ...a, outS: 13, note: 'x' });
	});
});

describe('moveLine and removeLine', () => {
	it('moves a line to a new index', () => {
		expect(ids(moveLine([a, b, c], 0, 2))).toEqual([2, 3, 1]);
		expect(ids(moveLine([a, b, c], 2, 0))).toEqual([3, 1, 2]);
		expect(ids(moveLine([a, b, c], 1, 1))).toEqual([1, 2, 3]);
		expect(ids(moveLine([a, b, c], 0, 9))).toEqual([2, 3, 1]);
	});

	it('removes a line and leaves the input alone', () => {
		const lines = [a, b, c];
		expect(ids(removeLine(lines, 1))).toEqual([1, 3]);
		expect(ids(lines)).toEqual([1, 2, 3]);
	});
});

describe('the reel clock', () => {
	it('times each line on whole 30 fps frames, as the render cuts it', () => {
		expect(lineLength(a)).toBe(5.5);
		expect(lineLength(b)).toBe(143 / 30);
		expect(timelineDuration([a, b, c], 2)).toBe((60 + 165 + 143 + 30) / 30);
		expect(timelineDuration([], 0)).toBe(0);
	});

	it('starts each line after the title and the lines before it', () => {
		expect(lineStarts([a, b, c], 2)).toEqual([2, 7.5, (60 + 165 + 143) / 30]);
		expect(lineStarts([a, b], 0)).toEqual([0, 5.5]);
	});

	it('finds the title or the line at a time, and the seconds into it', () => {
		expect(lineAt([a, b], 1.25, 2)).toEqual({ kind: 'title', offsetS: 1.25 });
		expect(lineAt([a, b], 2, 2)).toEqual({ kind: 'line', index: 0, offsetS: 0 });
		expect(lineAt([a, b], 7.4, 2)).toEqual({ kind: 'line', index: 0, offsetS: expect.closeTo(5.4, 9) });
		expect(lineAt([a, b], 7.5, 2)).toEqual({ kind: 'line', index: 1, offsetS: 0 });
		expect(lineAt([a, b], 3, 0)).toEqual({ kind: 'line', index: 0, offsetS: 3 });
	});

	it('holds a time outside the reel at its ends', () => {
		expect(lineAt([a, b], -1, 0)).toEqual({ kind: 'line', index: 0, offsetS: 0 });
		expect(lineAt([a, b], -1, 2)).toEqual({ kind: 'title', offsetS: 0 });
		expect(lineAt([a, b], 99, 2)).toEqual({ kind: 'line', index: 1, offsetS: lineLength(b) });
		expect(lineAt([], 1, 2)).toEqual({ kind: 'title', offsetS: 1 });
		expect(lineAt([], 1, 0)).toBeNull();
	});

	it('turns a line and a time in its file into reel time and back', () => {
		expect(reelTimeOf([a, b], 1, 30, 2)).toBe(8);
		expect(lineAt([a, b], 8, 2)).toEqual({ kind: 'line', index: 1, offsetS: 0.5 });
		expect(reelTimeOf([a, b], 0, 1, 2)).toBe(2);
		expect(reelTimeOf([a, b], 0, 99, 0)).toBe(5.5);
	});
});

describe('parseLines', () => {
	const sources = new Map([
		[1, gopro],
		[2, gopro],
		[4, long]
	]);
	const of = (id: number) => sources.get(id);

	it('snaps each span to its file’s frames', () => {
		expect(parseLines([{ clipId: 4, inS: 262.0954, outS: 270.04 }, { clipId: 1, inS: 9, outS: 14.5 }], of)).toEqual({
			lines: [
				{ clipId: 4, inS: 262.095, outS: 270.036 },
				{ clipId: 1, inS: 9, outS: 14.5 }
			],
			dropped: 0
		});
		expect(parseLines([], of)).toEqual({ lines: [], dropped: 0 });
	});

	it('drops and counts a line whose clip is gone', () => {
		expect(parseLines([{ clipId: 9, inS: 1, outS: 2 }, a], of)).toEqual({ lines: [a], dropped: 1 });
	});

	it('refuses what it can’t read', () => {
		expect(parseLines({ clipId: 1 }, of)).toEqual({ error: 'Lines are a list' });
		expect(parseLines([{ clipId: 1, inS: 'x', outS: 2 }], of)).toHaveProperty('error');
		expect(parseLines([a, a], of)).toEqual({ error: 'Clip 1 is on the timeline twice' });
		expect(parseLines([{ clipId: 1, inS: 5, outS: 5 }], of)).toHaveProperty('error');
		expect(parseLines([{ clipId: 1, inS: 70, outS: 75.5 }], of)).toHaveProperty('error');
		expect(parseLines([{ clipId: 1, inS: -0.1, outS: 2 }], of)).toHaveProperty('error');
		expect(parseLines([{ clipId: 1, inS: 74.99, outS: 75 }], of)).toEqual({ lines: [{ clipId: 1, inS: 74.983, outS: 75 }], dropped: 0 });
	});
});
