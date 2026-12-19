import { describe, expect, it } from 'vitest';
import type { ReelCandidate } from './reels.ts';
import {
	clipLine,
	lineAt,
	lineLength,
	lineStarts,
	moveLine,
	parseLines,
	reelTimeOf,
	allLines,
	keepSelected,
	NO_SELECTION,
	pickLine,
	removeLines,
	repadLines,
	sameLine,
	stripSegments,
	timelineDuration,
	timeOfX,
	trimLine,
	xOfTime,
	type Line
} from './timeline.ts';

const NTSC = 30000 / 1001;
const gopro = { durationS: 75, fps: 60 };
const long = { durationS: 1317.783133, fps: NTSC };

const a: Line = { clipId: 1, inS: 9, outS: 14.5, crop: null };
const b: Line = { clipId: 2, inS: 29.5, outS: 34.25, crop: null };
const c: Line = { clipId: 3, inS: 0, outS: 1, crop: null };
const ids = (ls: readonly Line[]) => ls.map((l) => l.clipId);

describe('trimLine', () => {
	it('moves an end to the nearest frame start', () => {
		expect(trimLine(a, 'in', 8.009, gopro)).toEqual({ ...a, inS: 8.017 });
		expect(trimLine(a, 'out', 20.001, gopro)).toEqual({ ...a, outS: 20 });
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
		expect(trimLine(a, 'in', 14.5, gopro)).toEqual({ ...a, inS: 14.483 });
		expect(trimLine(a, 'in', 30, gopro).inS).toBe(14.483);
		expect(trimLine(a, 'out', 2, gopro)).toEqual({ ...a, outS: 9.017 });
	});

	it('keeps what else the line carries', () => {
		expect(trimLine({ ...a, note: 'x' }, 'out', 13, gopro)).toEqual({ ...a, outS: 13, note: 'x' });
	});
});

describe('moveLine and removeLines', () => {
	it('moves a line to a new index', () => {
		expect(ids(moveLine([a, b, c], 0, 2))).toEqual([2, 3, 1]);
		expect(ids(moveLine([a, b, c], 2, 0))).toEqual([3, 1, 2]);
		expect(ids(moveLine([a, b, c], 1, 1))).toEqual([1, 2, 3]);
		expect(ids(moveLine([a, b, c], 0, 9))).toEqual([2, 3, 1]);
	});

	it('removes a line and leaves the input alone', () => {
		const lines = [a, b, c];
		expect(ids(removeLines(lines, new Set([2])))).toEqual([1, 3]);
		expect(ids(removeLines(lines, new Set([1, 3, 9])))).toEqual([2]);
		expect(ids(lines)).toEqual([1, 2, 3]);
	});
});

describe('clipLine and sameLine', () => {
	const zoom = { start: { x: 0.25, y: 0, w: 0.5, h: 0.5 }, end: null };
	const clip: ReelCandidate = {
		id: 7,
		sessionId: 1,
		sessionDate: '2026-07-09',
		order: 0,
		name: 'Clip 1',
		sourceId: 1,
		sourceDurationS: 75,
		sourceFps: 60,
		inS: 10,
		outS: 14,
		crop: zoom,
		tags: []
	};

	it('makes a line of the padded span, framed as the clip is', () => {
		expect(clipLine({ clip, inS: 9, outS: 14.5 })).toEqual({ clipId: 7, inS: 9, outS: 14.5, crop: zoom });
		expect(clipLine({ clip: { ...clip, crop: null }, inS: 9, outS: 14.5 }).crop).toBeNull();
	});

	it('tells lines apart by clip, span, and framing', () => {
		const line = clipLine({ clip, inS: 9, outS: 14.5 });
		expect(sameLine(line, { ...line, crop: { start: { ...zoom.start }, end: null } })).toBe(true);
		expect(sameLine(line, { ...line, crop: null })).toBe(false);
		expect(sameLine(line, { ...line, outS: 14.517 })).toBe(false);
		expect(sameLine(line, { ...line, clipId: 8 })).toBe(false);
	});
});

describe('pickLine, allLines, and keepSelected', () => {
	const lines = [{ clipId: 5 }, { clipId: 2 }, { clipId: 9 }, { clipId: 4 }, { clipId: 7 }];
	const sel = (ids: number[], anchor: number | null) => ({ ids: new Set(ids), anchor });

	it('selects one line with a plain click, and makes it the anchor', () => {
		expect(pickLine(sel([5, 2], 5), lines, 9, 'one')).toEqual(sel([9], 9));
	});

	it('toggles one line with Cmd+click, and ranges from the last one clicked', () => {
		const a = pickLine(sel([2], 2), lines, 4, 'toggle');
		expect(a).toEqual(sel([2, 4], 4));
		expect(pickLine(a, lines, 2, 'toggle')).toEqual(sel([4], 2));
		expect(pickLine(a, lines, 5, 'range')).toEqual(sel([5, 2, 9, 4], 4));
	});

	it('selects the run between the anchor and the line in timeline order, either way', () => {
		expect(pickLine(sel([2], 2), lines, 7, 'range')).toEqual(sel([2, 9, 4, 7], 2));
		expect(pickLine(sel([4], 4), lines, 5, 'range')).toEqual(sel([5, 2, 9, 4], 4));
		expect(pickLine(NO_SELECTION, lines, 9, 'range')).toEqual(sel([9], 9));
	});

	it('selects every line, and drops lines that left the timeline', () => {
		expect(allLines(lines)).toEqual(sel([5, 2, 9, 4, 7], 5));
		expect(allLines([])).toEqual(NO_SELECTION);
		const kept = sel([2, 9], 2);
		expect(keepSelected(kept, lines)).toBe(kept);
		expect(keepSelected(sel([2, 8], 8), lines)).toEqual(sel([2], null));
	});
});

describe('repadLines', () => {
	const candidate = (id: number, inS: number, outS: number, padBeforeS: number | null, padAfterS: number | null): ReelCandidate => ({
		id,
		sessionId: 1,
		sessionDate: '2026-07-09',
		order: id,
		name: `Clip ${id}`,
		sourceId: 1,
		sourceDurationS: 75,
		sourceFps: 60,
		inS,
		outS,
		crop: null,
		tags: [{ playerId: null, playerName: null, actionKey: padBeforeS === null ? 's' : 'f', padBeforeS, padAfterS }]
	});
	const score = candidate(1, 10, 14, null, null);
	const freeThrow = candidate(2, 30, 32, 0.5, 0.25);
	const zoom = { start: { x: 0.5, y: 0, w: 0.5, h: 0.5 }, end: null };
	const clipOf = (id: number) => [score, freeThrow].find((c) => c.id === id);
	const trimmed: Line[] = [
		{ clipId: 2, inS: 29.517, outS: 32.25, crop: null },
		{ clipId: 1, inS: 9.5, outS: 14.5, crop: zoom },
		{ clipId: 9, inS: 1, outS: 2, crop: null }
	];

	it('pads each clip again, replacing hand trims, with an action’s own padding still winning', () => {
		expect(repadLines(trimmed, clipOf, { padBeforeS: 2, padAfterS: 1 })).toEqual([
			{ clipId: 2, inS: 29.5, outS: 32.25, crop: null },
			{ clipId: 1, inS: 8, outS: 15, crop: zoom },
			{ clipId: 9, inS: 1, outS: 2, crop: null }
		]);
	});

	it('keeps each line’s place and framing', () => {
		const out = repadLines(trimmed, clipOf, { padBeforeS: 0, padAfterS: 0 });
		expect(out.map((l) => [l.clipId, l.crop])).toEqual(trimmed.map((l) => [l.clipId, l.crop]));
		expect(out[1]).toEqual({ clipId: 1, inS: 10, outS: 14, crop: zoom });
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
				{ clipId: 4, inS: 262.095, outS: 270.036, crop: null },
				{ clipId: 1, inS: 9, outS: 14.5, crop: null }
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
		expect(parseLines([{ clipId: 1, inS: 74.99, outS: 75 }], of)).toEqual({ lines: [{ clipId: 1, inS: 74.983, outS: 75, crop: null }], dropped: 0 });
	});

	it('keeps each line’s crop, read by parseCrop', () => {
		const hold = { start: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, end: null };
		const move = { start: hold.start, end: { x: 0, y: 0, w: 1, h: 1 } };
		const parsed = parseLines([{ ...a, crop: hold }, { ...b, crop: move }], of);
		expect(parsed).toEqual({ lines: [{ ...a, crop: hold }, { ...b, crop: move }], dropped: 0 });
		expect(parseLines([{ ...a, crop: { start: { x: 0.9, y: 0, w: 0.5, h: 0.5 }, end: null } }], of)).toEqual({ error: 'Line 1: A rect stays inside the frame' });
		expect(parseLines([{ ...a, crop: 'zoom' }], of)).toHaveProperty('error');
	});
});

describe('stripSegments', () => {
	it('draws each line as wide as its length when everything fits', () => {
		const { pps, segments } = stripSegments([4, 6], 2, 1200, 40);
		expect(pps).toBe(100);
		expect(segments).toEqual([
			{ t: 0, len: 2, x: 0, w: 200 },
			{ t: 2, len: 4, x: 200, w: 400 },
			{ t: 6, len: 6, x: 600, w: 600 }
		]);
	});

	it('keeps a short line grabbable and fits the rest in the room left', () => {
		const { pps, segments } = stripSegments([1, 49], 0, 500, 40);
		expect(segments[0].w).toBe(40);
		expect(pps).toBeCloseTo(460 / 49, 9);
		expect(segments[1].x + segments[1].w).toBeCloseTo(500, 9);
	});

	it('holds the scale a drag started with', () => {
		const { pps, segments } = stripSegments([4, 8], 0, 1200, 40, 100);
		expect(pps).toBe(100);
		expect(segments.map((s) => s.w)).toEqual([400, 800]);
	});

	it('has nothing to lay out with no lines and no title', () => {
		expect(stripSegments([], 0, 800, 40).segments).toEqual([]);
	});
});

describe('xOfTime and timeOfX', () => {
	const { segments } = stripSegments([1, 49], 2, 1000, 40);

	it('map reel time to the strip and back, inside short lines too', () => {
		for (const t of [0, 1, 2, 2.5, 3, 20, 52]) expect(timeOfX(segments, xOfTime(segments, t))).toBeCloseTo(t, 9);
		expect(xOfTime(segments, 2.5)).toBeCloseTo(segments[1].x + 20, 9);
	});

	it('hold times and places outside the strip at its ends', () => {
		expect(xOfTime(segments, 99)).toBeCloseTo(1000, 9);
		expect(timeOfX(segments, -5)).toBe(0);
		expect(timeOfX(segments, 5000)).toBe(52);
	});
});
