/**
 * A part of the frame as fractions of its width and height, from the top left. The frame is 16:9:
 * the source itself, or for footage of another shape, the source padded out to 16:9 the way the
 * reel fits it. A crop's rects are 16:9 too, so `h` always equals `w`.
 */
export type Rect = { x: number; y: number; w: number; h: number };

/**
 * A timeline line's framing. With `end` null the line holds `start` throughout. With `end` set the
 * rect moves linearly from `start` at the line's in point to `end` at its out point.
 */
export type Crop = { start: Rect; end: Rect | null };

/** Which rect of a crop: the one at the line's in point, or at its out point. */
export type CropEnd = 'start' | 'end';

export type Size = { width: number; height: number };

/** A box in a stage, in pixels from the stage's top left. */
export type Box = { left: number; top: number; width: number; height: number };

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
export const ZOOM_STEP = 0.1;
/** The zoom a line starts at when it is first zoomed. */
export const ZOOM_START = 1.5;
/** Fewer source rows than this under the rect shows soft in a 1080p reel. */
export const SOFT_ROWS = 720;

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
/** Rects keep four decimals: a ten-thousandth of a 4K frame's width is under half a pixel. */
const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

export const zoomOf = (r: Rect) => 1 / r.w;

/** The zoom rounded to the 0.1 steps the controls move in, as the badge and the presets show it. */
export const zoomStep = (r: Rect) => Math.round(zoomOf(r) * 10) / 10;

export const centerOf = (r: Rect) => ({ cx: r.x + r.w / 2, cy: r.y + r.h / 2 });

/** A 16:9 rect `1 / zoom` of the frame wide, zoom held to 1 to 4, centered on (cx, cy) as near as the frame allows. */
export function fitRect(zoom: number, cx: number, cy: number): Rect {
	const w = round4(1 / clamp(zoom, ZOOM_MIN, ZOOM_MAX));
	return { x: round4(clamp(cx - w / 2, 0, 1 - w)), y: round4(clamp(cy - w / 2, 0, 1 - w)), w, h: w };
}

/** The rect moved by (dx, dy), stopping at the frame's edges. */
export function moveRect(r: Rect, dx: number, dy: number): Rect {
	const { cx, cy } = centerOf(r);
	return fitRect(zoomOf(r), cx + dx, cy + dy);
}

/** The rect at another zoom around the same center. */
export function zoomRect(r: Rect, zoom: number): Rect {
	const { cx, cy } = centerOf(r);
	return fitRect(zoom, cx, cy);
}

export type Corner = 'nw' | 'ne' | 'sw' | 'se';

/**
 * The rect with one corner dragged to (px, py). The opposite corner stays put, and the rect stays
 * 16:9 at the size of whichever axis the pointer is farther out on, inside the frame and within
 * the zoom limits.
 */
export function resizeRect(r: Rect, corner: Corner, px: number, py: number): Rect {
	const west = corner === 'nw' || corner === 'sw';
	const north = corner === 'nw' || corner === 'ne';
	const ax = west ? r.x + r.w : r.x;
	const ay = north ? r.y + r.h : r.y;
	const room = Math.min(west ? ax : 1 - ax, north ? ay : 1 - ay);
	const w = clamp(Math.max(Math.abs(px - ax), Math.abs(py - ay)), 1 / ZOOM_MAX, Math.max(1 / ZOOM_MAX, room));
	const x = west ? ax - w : ax;
	const y = north ? ay - w : ay;
	return fitRect(1 / w, x + w / 2, y + w / 2);
}

export const sameRect = (a: Rect | null, b: Rect | null) => a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

/** True when two framings show the same thing: both full frame, or the same rects. */
export function sameCrop(a: Crop | null, b: Crop | null): boolean {
	return a === b || (a !== null && b !== null && sameRect(a.start, b.start) && sameRect(a.end, b.end));
}

/** The rect a crop shows at `t01` of its line, 0 at the in point and 1 at the out point. */
export function rectAt(crop: Crop, t01: number): Rect {
	const { start, end } = crop;
	if (!end) return start;
	const t = clamp(t01, 0, 1);
	const at = (k: keyof Rect) => start[k] + (end[k] - start[k]) * t;
	return { x: at('x'), y: at('y'), w: at('w'), h: at('h') };
}

/**
 * The transform that shows `r` filling a 16:9 stage, for an element that fills the stage with
 * `transform-origin: 0 0`: shift the rect's corner to the stage's, then scale it up to the stage.
 */
export function cssTransform(r: Rect): string {
	return `scale(${1 / r.w}) translate(${-r.x * 100}%, ${-r.y * 100}%)`;
}

/** Where the 16:9 frame shows in a stage that letterboxes it, as `object-fit: contain` does: the largest 16:9 box, centered. */
export function letterbox(stage: Size): Box {
	const width = Math.min(stage.width, (stage.height * 16) / 9);
	const height = (width * 9) / 16;
	return { left: (stage.width - width) / 2, top: (stage.height - height) / 2, width, height };
}

/**
 * The transform that shows `r` filling `box`, the frame's place in a stage of another shape, for a
 * `<video>` that fills the stage and letterboxes its picture: `cssTransform`'s scale and shift, with
 * its origin at the box's corner and its shift in pixels of the box. The scaled picture spills past
 * the box, so the stage covers what lies outside it.
 */
export function boxTransform(r: Rect, box: Box): { transform: string; origin: string } {
	return { transform: `scale(${1 / r.w}) translate(${-r.x * box.width}px, ${-r.y * box.height}px)`, origin: `${box.left}px ${box.top}px` };
}

const even = (n: number) => 2 * Math.round(n / 2);

/** The 16:9 frame a source fills at its own resolution: itself, or padded out to 16:9 when it is another shape. */
export function frameSize(source: Size): Size {
	return source.width * 9 >= source.height * 16
		? { width: even(source.width), height: even((source.width * 9) / 16) }
		: { width: even((source.height * 16) / 9), height: even(source.height) };
}

/** A number for an ffmpeg expression: at most six decimals, no exponent. */
const num = (n: number) => String(Math.round(n * 1e6) / 1e6);

/**
 * A linear expression from `a` at a part's first frame to `b` at its out point, `frames` frames
 * later. perspective counts output frames in `on` from 1, so a part's first frame is `on` 1.
 */
function lerp(a: number, b: number, frames: number): string {
	const d = b - a;
	return Math.abs(d) < 1e-9 ? num(a) : `${num(a)}${d < 0 ? '-' : '+'}${num(Math.abs(d))}*(on-1)/${frames}`;
}

/**
 * The ffmpeg filters that cut a crop out of a source's 30 fps frames and scale it to 1080p, for a
 * part `frames` frames long. Footage that isn't 16:9 is padded to 16:9 at its own resolution
 * first, so the rect means the same frame the preview shows. A hold crops whole even pixels. A
 * move can't use `crop`, whose size is fixed once the filter starts, so it maps the rect at each
 * frame onto the whole picture with `perspective`, evaluated per frame and to a fraction of a
 * pixel, so a slow pan doesn't step.
 */
export function cropFilter(crop: Crop, source: Size, frames: number): string {
	const frame = frameSize(source);
	const pad = frame.width !== source.width || frame.height !== source.height ? `pad=${frame.width}:${frame.height}:(ow-iw)/2:(oh-ih)/2,` : '';
	const scale = 'scale=1920:1080:out_range=tv';
	if (!crop.end) {
		const r = crop.start;
		const w = Math.min(frame.width, even(r.w * frame.width));
		const h = Math.min(frame.height, even(r.h * frame.height));
		const x = clamp(even(r.x * frame.width), 0, frame.width - w);
		const y = clamp(even(r.y * frame.height), 0, frame.height - h);
		return `${pad}crop=${w}:${h}:${x}:${y},${scale}`;
	}
	const { start: s, end: e } = crop;
	const left = `W*(${lerp(s.x, e.x, frames)})`;
	const right = `W*(${lerp(s.x + s.w, e.x + e.w, frames)})`;
	const top = `H*(${lerp(s.y, e.y, frames)})`;
	const bottom = `H*(${lerp(s.y + s.h, e.y + e.h, frames)})`;
	const corners = [left, top, right, top, left, bottom, right, bottom].map((v, i) => `${i % 2 ? 'y' : 'x'}${i >> 1}=${v}`);
	return `${pad}perspective=${corners.join(':')}:interpolation=cubic:eval=frame,${scale}`;
}

/** How many of the source's rows the rect covers, which the reel scales to 1080. */
export function effectiveHeight(r: Rect, source: Size): number {
	return Math.min(source.height, Math.round(r.h * frameSize(source).height));
}

/** The readout under the framing controls: "2.0× · 540 p", soft below 720 rows. */
export function zoomReadout(r: Rect, source: Size): { text: string; soft: boolean } {
	const rows = effectiveHeight(r, source);
	return { text: `${zoomOf(r).toFixed(1)}× · ${rows} p`, soft: rows < SOFT_ROWS };
}

/** A line's badge on the timeline: "2×" for a hold, "1.5→2×" for a move, "2× pan" for a move at one zoom. */
export function cropBadge(crop: Crop): string {
	const a = zoomStep(crop.start);
	if (!crop.end) return `${a}×`;
	const b = zoomStep(crop.end);
	return a === b ? `${a}× pan` : `${a}→${b}×`;
}

/** A framing in words: "Full frame", "Zoom 2×, held", "Zoom 1.5→2×", or "Zoom 2× pan". */
export function cropLabel(crop: Crop | null): string {
	return crop ? `Zoom ${cropBadge(crop)}${crop.end ? '' : ', held'}` : 'Full frame';
}

/** A framing in a few words, for the editor's folded Framing row: "Full frame", "2× hold", "1.5→2×", or "2× pan". */
export function cropSummary(crop: Crop | null): string {
	return crop ? `${cropBadge(crop)}${crop.end ? '' : ' hold'}` : 'Full frame';
}

type Parsed<T> = T | { error: string };

/** Fractions may drift this far past their limits in a request and still be read. */
const SLACK = 1e-3;

/** Reads a rect from a request or the settings file: 16:9, inside the frame, zoom 1 to 4. */
export function parseRect(input: unknown): Parsed<Rect> {
	const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
	const [x, y, w, h] = [o.x, o.y, o.w, o.h].map(Number);
	if (![x, y, w, h].every(Number.isFinite)) return { error: 'A rect needs x, y, w, and h' };
	if (Math.abs(w - h) > SLACK) return { error: 'A rect is 16:9, so its w and h are equal' };
	if (w < 1 / ZOOM_MAX - SLACK || w > 1 + SLACK) return { error: `Zoom is ${ZOOM_MIN} to ${ZOOM_MAX}` };
	if (x < -SLACK || y < -SLACK || x + w > 1 + SLACK || y + h > 1 + SLACK) return { error: 'A rect stays inside the frame' };
	return fitRect(1 / w, x + w / 2, y + w / 2);
}

/** Reads a line's crop from a request: null, or a start rect and an end rect or null. */
export function parseCrop(input: unknown): Parsed<Crop | null> {
	if (input === null || input === undefined) return null;
	if (typeof input !== 'object') return { error: 'A crop is { start, end }' };
	const o = input as Record<string, unknown>;
	const start = parseRect(o.start);
	if ('error' in start) return start;
	if (o.end === null || o.end === undefined) return { start, end: null };
	const end = parseRect(o.end);
	if ('error' in end) return end;
	return { start, end };
}
