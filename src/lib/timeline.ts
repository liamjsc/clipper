import { parseCrop, sameCrop, type Crop } from './crop.ts';
import { paddedSpan, partFrames, REEL_FPS, reelDuration, titleFrames, type Padding, type ReelCandidate, type ReelLine } from './reels.ts';
import { frameStart, toFrame } from './timecode.ts';

/** A span of a source file, in seconds: what the reel clock needs of a line. */
export type Span = { inS: number; outS: number };

/**
 * One clip's span on a draft reel's timeline, in seconds of the clip's source file, and how it is
 * framed. Its place on the timeline is its index. A clip is on a timeline at most once, so
 * `clipId` names the line.
 */
export type Line = Span & { clipId: number; crop: Crop | null };

/**
 * The line a fill makes of a clip: the clip's padded span (`reelLines`), framed the way the clip
 * is. Reset to clip goes back to it.
 */
export function clipLine(l: ReelLine): Line {
	return { clipId: l.clip.id, inS: l.inS, outS: l.outS, crop: l.clip.crop };
}

/**
 * The lines padded again: each line's span becomes its clip's span padded by `pad` (`paddedSpan`,
 * so an action's own padding still wins), replacing any hand trim. Each line keeps its place and
 * its framing. A line whose clip `clipOf` doesn't know stays as it is.
 */
export function repadLines(lines: readonly Line[], clipOf: (clipId: number) => ReelCandidate | undefined, pad: Padding): Line[] {
	return lines.map((l) => {
		const clip = clipOf(l.clipId);
		return clip ? { ...l, ...paddedSpan(clip, pad) } : l;
	});
}

/** True when two lines cut the same span of the same clip, framed the same way. */
export function sameLine(a: Line, b: Line): boolean {
	return a.clipId === b.clipId && a.inS === b.inS && a.outS === b.outS && sameCrop(a.crop, b.crop);
}

/** The lines the strip has selected, by clip, and the line a Shift+click ranges from. */
export type Selection = { ids: ReadonlySet<number>; anchor: number | null };

export const NO_SELECTION: Selection = { ids: new Set(), anchor: null };

/** How a click picks lines: that line alone, a toggle of it (Cmd+click), or the run from the anchor to it (Shift+click). */
export type Pick = 'one' | 'toggle' | 'range';

/**
 * The selection after a click on a line. A plain click or a toggle makes that line the anchor. A
 * range runs from the anchor to the line, in timeline order, and is a plain click with no anchor.
 */
export function pickLine(sel: Selection, lines: readonly { clipId: number }[], clipId: number, pick: Pick): Selection {
	if (pick === 'toggle') {
		const ids = new Set(sel.ids);
		if (!ids.delete(clipId)) ids.add(clipId);
		return { ids, anchor: clipId };
	}
	const from = lines.findIndex((l) => l.clipId === sel.anchor);
	const to = lines.findIndex((l) => l.clipId === clipId);
	if (pick === 'range' && from >= 0 && to >= 0) {
		return { ids: new Set(lines.slice(Math.min(from, to), Math.max(from, to) + 1).map((l) => l.clipId)), anchor: sel.anchor };
	}
	return { ids: new Set([clipId]), anchor: clipId };
}

/** Every line selected, ranging from the first. */
export function allLines(lines: readonly { clipId: number }[]): Selection {
	return { ids: new Set(lines.map((l) => l.clipId)), anchor: lines[0]?.clipId ?? null };
}

/** The selection less the lines no longer on the timeline. It comes back unchanged when they all are. */
export function keepSelected(sel: Selection, lines: readonly { clipId: number }[]): Selection {
	const on = new Set(lines.map((l) => l.clipId));
	if ([...sel.ids].every((id) => on.has(id)) && (sel.anchor === null || on.has(sel.anchor))) return sel;
	return { ids: new Set([...sel.ids].filter((id) => on.has(id))), anchor: sel.anchor !== null && on.has(sel.anchor) ? sel.anchor : null };
}

/** The file a line is cut from, which bounds its span. */
export type LineSource = { durationS: number; fps: number };

/** The frame a span may end on at the latest: the file's frame count, as `padSpan` clamps. */
const endFrame = (source: LineSource) => Math.floor(source.durationS * source.fps + 1e-4);

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * Moves one end of a line to `toS`, snapped to the nearest frame start, inside the file and at
 * least one frame from the other end.
 */
export function trimLine<L extends Span>(line: L, side: 'in' | 'out', toS: number, source: LineSource): L {
	const fps = source.fps;
	const frame = Math.round(toS * fps);
	if (side === 'in') return { ...line, inS: frameStart(clamp(frame, 0, toFrame(line.outS, fps) - 1), fps) };
	return { ...line, outS: frameStart(clamp(frame, toFrame(line.inS, fps) + 1, endFrame(source)), fps) };
}

/** The lines with the one at `from` moved to index `to`. */
export function moveLine<L>(lines: readonly L[], from: number, to: number): L[] {
	const out = [...lines];
	const [line] = out.splice(from, 1);
	out.splice(clamp(to, 0, out.length), 0, line);
	return out;
}

/** The lines less those of the clips in `ids`. */
export function removeLines<L extends { clipId: number }>(lines: readonly L[], ids: ReadonlySet<number>): L[] {
	return lines.filter((l) => !ids.has(l.clipId));
}

/** How long a line plays in the reel: its span on whole 30 fps frames, as the render cuts it. */
export function lineLength(line: Span): number {
	return partFrames(line.inS, line.outS) / REEL_FPS;
}

/** The reel's length with these lines and an opening title of `titleS` seconds (0 for none). */
export function timelineDuration(lines: readonly Span[], titleS: number): number {
	return reelDuration(lines, titleS);
}

/** Where each line starts on the reel's clock, after the title. */
export function lineStarts(lines: readonly Span[], titleS: number): number[] {
	let frames = titleFrames(titleS);
	return lines.map((l) => {
		const start = frames / REEL_FPS;
		frames += partFrames(l.inS, l.outS);
		return start;
	});
}

/** A moment on the reel's clock: in the opening title, or in a line, with seconds since it started. */
export type Place = { kind: 'title'; offsetS: number } | { kind: 'line'; index: number; offsetS: number };

/**
 * What the reel shows at `t` seconds. A time past the end is the last line's end, and a time
 * before 0 is the start. With no lines there is only the title, or nothing.
 */
export function lineAt(lines: readonly Span[], t: number, titleS: number): Place | null {
	const title = titleFrames(titleS) / REEL_FPS;
	if (lines.length === 0) return title > 0 ? { kind: 'title', offsetS: clamp(t, 0, title) } : null;
	if (title > 0 && t < title) return { kind: 'title', offsetS: Math.max(0, t) };
	const starts = lineStarts(lines, titleS);
	let index = lines.length - 1;
	while (index > 0 && starts[index] > t) index--;
	return { kind: 'line', index, offsetS: clamp(t - starts[index], 0, lineLength(lines[index])) };
}

/** The reel time at which line `index` shows `sourceS` of its file, held inside the line. */
export function reelTimeOf(lines: readonly Span[], index: number, sourceS: number, titleS: number): number {
	const line = lines[index];
	return lineStarts(lines, titleS)[index] + clamp(sourceS - line.inS, 0, lineLength(line));
}

/**
 * Reads a draft's lines from a request body: a list of `{ clipId, inS, outS, crop }`. Each span is
 * snapped to its file's frames and must hold at least one frame inside the file. A crop is checked
 * by `parseCrop`, and a line without one is full frame. A line whose clip `sourceOf` doesn't know
 * was deleted, so it is dropped and counted rather than refused.
 */
export function parseLines(input: unknown, sourceOf: (clipId: number) => LineSource | undefined): { lines: Line[]; dropped: number } | { error: string } {
	if (!Array.isArray(input)) return { error: 'Lines are a list' };
	const seen = new Set<number>();
	const lines: Line[] = [];
	let dropped = 0;
	for (const [i, item] of input.entries()) {
		const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
		const clipId = Number(o.clipId);
		const inS = Number(o.inS);
		const outS = Number(o.outS);
		if (!Number.isInteger(clipId) || clipId <= 0 || !Number.isFinite(inS) || !Number.isFinite(outS)) return { error: `Line ${i + 1} needs a clipId, inS, and outS` };
		if (seen.has(clipId)) return { error: `Clip ${clipId} is on the timeline twice` };
		const crop = parseCrop(o.crop);
		if (crop && 'error' in crop) return { error: `Line ${i + 1}: ${crop.error}` };
		seen.add(clipId);
		const source = sourceOf(clipId);
		if (!source) {
			dropped++;
			continue;
		}
		const inFrame = toFrame(inS, source.fps);
		const outFrame = toFrame(outS, source.fps);
		if (inFrame < 0 || outFrame > endFrame(source) || outFrame <= inFrame) return { error: `Line ${i + 1} must hold at least one frame inside its video` };
		lines.push({ clipId, inS: frameStart(inFrame, source.fps), outS: frameStart(outFrame, source.fps), crop });
	}
	return { lines, dropped };
}

/** A stretch of the strip: the title or one line, from `t` for `len` seconds, drawn from `x` for `w` px. */
export type Segment = { t: number; len: number; x: number; w: number };

/**
 * Lays the strip out: the title (when `titleLen` is above 0) and then each line, each as wide as its
 * length at `pps` pixels a second but no narrower than `minW`, so a 1 s free throw can still be
 * grabbed. Without `pps`, the scale is the largest at which everything fits `width`. A drag passes
 * the scale it started with, so the strip doesn't rescale under the pointer.
 */
export function stripSegments(lengths: readonly number[], titleLen: number, width: number, minW: number, pps?: number): { pps: number; segments: Segment[] } {
	const lens = titleLen > 0 ? [titleLen, ...lengths] : [...lengths];
	let scale = pps ?? 0;
	if (pps === undefined) {
		const total = lens.reduce((a, b) => a + b, 0);
		scale = total > 0 ? width / total : 0;
		for (let i = 0; i < lens.length; i++) {
			const narrow = lengths.filter((l) => l * scale < minW);
			const wide = lens.reduce((a, b) => a + b, 0) - narrow.reduce((a, b) => a + b, 0);
			const room = width - narrow.length * minW;
			const next = wide > 0 && room > 0 ? room / wide : scale;
			if (Math.abs(next - scale) < 1e-9) break;
			scale = next;
		}
	}
	let t = 0;
	let x = 0;
	const segments = lens.map((len, i) => {
		const isTitle = titleLen > 0 && i === 0;
		const w = isTitle ? len * scale : Math.max(minW, len * scale);
		const s = { t, len, x, w };
		t += len;
		x += w;
		return s;
	});
	return { pps: scale, segments };
}

/** The x of reel time `t` on the strip. */
export function xOfTime(segments: readonly Segment[], t: number): number {
	const s = segments.findLast((s) => s.t <= t) ?? segments[0];
	if (!s) return 0;
	return s.x + (s.len > 0 ? Math.min(1, Math.max(0, (t - s.t) / s.len)) : 0) * s.w;
}

/** The reel time at `x` on the strip. */
export function timeOfX(segments: readonly Segment[], x: number): number {
	const s = segments.findLast((s) => s.x <= x) ?? segments[0];
	if (!s) return 0;
	return s.t + (s.w > 0 ? Math.min(1, Math.max(0, (x - s.x) / s.w)) : 0) * s.len;
}
