import { describe, expect, it } from 'vitest';
import {
	boxTransform,
	cropBadge,
	cropFilter,
	cropLabel,
	cropSummary,
	cssTransform,
	effectiveHeight,
	fitRect,
	frameSize,
	letterbox,
	moveRect,
	parseCrop,
	parseRect,
	rectAt,
	resizeRect,
	sameCrop,
	zoomOf,
	zoomReadout,
	zoomRect,
	type Crop,
	type Rect
} from './crop.ts';

const HD = { width: 1920, height: 1080 };
const UHD = { width: 3840, height: 2160 };
const middle: Rect = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
const topLeft: Rect = { x: 0, y: 0, w: 0.25, h: 0.25 };

describe('fitRect', () => {
	it('centers a 16:9 rect 1 / zoom of the frame wide', () => {
		expect(fitRect(2, 0.5, 0.5)).toEqual(middle);
		expect(fitRect(1.5, 0.5, 0.5)).toEqual({ x: 0.1667, y: 0.1667, w: 0.6667, h: 0.6667 });
		expect(fitRect(1, 0.3, 0.9)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
	});

	it('stays inside the frame', () => {
		expect(fitRect(2, 0.05, 0.98)).toEqual({ x: 0, y: 0.5, w: 0.5, h: 0.5 });
		expect(fitRect(4, 1, 0)).toEqual({ x: 0.75, y: 0, w: 0.25, h: 0.25 });
	});

	it('holds the zoom to 1 to 4', () => {
		expect(zoomOf(fitRect(9, 0.5, 0.5))).toBe(4);
		expect(zoomOf(fitRect(0.5, 0.5, 0.5))).toBe(1);
	});
});

describe('moveRect and zoomRect', () => {
	it('moves the rect and stops at the edges', () => {
		expect(moveRect(middle, 0.1, -0.05)).toEqual({ x: 0.35, y: 0.2, w: 0.5, h: 0.5 });
		expect(moveRect(middle, 0.6, 0.6)).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
	});

	it('zooms around the center', () => {
		expect(zoomRect(middle, 4)).toEqual({ x: 0.375, y: 0.375, w: 0.25, h: 0.25 });
		expect(zoomRect(topLeft, 2)).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 });
	});
});

describe('resizeRect', () => {
	it('keeps the opposite corner where it was', () => {
		expect(resizeRect(middle, 'se', 0.85, 0.8)).toEqual({ x: 0.25, y: 0.25, w: 0.6, h: 0.6 });
		expect(resizeRect(middle, 'nw', 0.4, 0.45)).toEqual({ x: 0.4, y: 0.4, w: 0.35, h: 0.35 });
		expect(resizeRect(middle, 'ne', 0.9, 0.1)).toEqual({ x: 0.25, y: 0.1, w: 0.65, h: 0.65 });
	});

	it('stops at the frame and the zoom limits', () => {
		expect(resizeRect(middle, 'se', 2, 2)).toEqual({ x: 0.25, y: 0.25, w: 0.75, h: 0.75 });
		expect(resizeRect(middle, 'se', 0.3, 0.3)).toEqual({ x: 0.25, y: 0.25, w: 0.25, h: 0.25 });
	});
});

describe('sameCrop', () => {
	it('matches full frames and equal rects, whatever object holds them', () => {
		expect(sameCrop(null, null)).toBe(true);
		expect(sameCrop({ start: middle, end: null }, { start: { ...middle }, end: null })).toBe(true);
		expect(sameCrop({ start: middle, end: topLeft }, { start: { ...middle }, end: { ...topLeft } })).toBe(true);
	});

	it('tells a full frame, a hold, and a move apart', () => {
		expect(sameCrop(null, { start: middle, end: null })).toBe(false);
		expect(sameCrop({ start: middle, end: null }, { start: middle, end: middle })).toBe(false);
		expect(sameCrop({ start: middle, end: topLeft }, { start: topLeft, end: middle })).toBe(false);
		expect(sameCrop({ start: middle, end: null }, { start: { ...middle, x: 0.2501 }, end: null })).toBe(false);
	});
});

describe('rectAt', () => {
	const move: Crop = { start: topLeft, end: middle };

	it('holds one rect for the whole line', () => {
		expect(rectAt({ start: middle, end: null }, 0.7)).toEqual(middle);
	});

	it('moves linearly from the in point to the out point', () => {
		expect(rectAt(move, 0)).toEqual(topLeft);
		expect(rectAt(move, 1)).toEqual(middle);
		expect(rectAt(move, 0.5)).toEqual({ x: 0.125, y: 0.125, w: 0.375, h: 0.375 });
		expect(rectAt(move, 3)).toEqual(middle);
	});
});

describe('cssTransform', () => {
	/** Where the transform sends a point of a 1600x900 stage, with the origin at the top left. */
	function send(transform: string, px: number, py: number) {
		const [, s, tx, ty] = transform.match(/scale\(([-\d.e]+)\) translate\(([-\d.e]+)%, ([-\d.e]+)%\)/)!.map(Number);
		return [s * (px + (tx / 100) * 1600), s * (py + (ty / 100) * 900)];
	}

	it('fills the stage with the rect', () => {
		const t = cssTransform({ x: 0.1, y: 0.3, w: 0.4, h: 0.4 });
		const [x0, y0] = send(t, 0.1 * 1600, 0.3 * 900);
		const [x1, y1] = send(t, 0.5 * 1600, 0.7 * 900);
		expect([x0, y0].map((n) => Math.round(n * 1e6) / 1e6)).toEqual([0, 0]);
		expect([x1, y1].map((n) => Math.round(n * 1e6) / 1e6)).toEqual([1600, 900]);
	});
});

describe('letterbox and boxTransform', () => {
	it('centers the largest 16:9 box in a stage of any shape', () => {
		expect(letterbox({ width: 1600, height: 900 })).toEqual({ left: 0, top: 0, width: 1600, height: 900 });
		expect(letterbox({ width: 1096, height: 450 })).toEqual({ left: 148, top: 0, width: 800, height: 450 });
		expect(letterbox({ width: 800, height: 900 })).toEqual({ left: 0, top: 225, width: 800, height: 450 });
	});

	it('maps the rect onto the box: its corners land on the box’s corners', () => {
		const box = letterbox({ width: 1096, height: 450 });
		const { transform, origin } = boxTransform(middle, box);
		expect(origin).toBe('148px 0px');
		expect(transform).toBe('scale(2) translate(-200px, -112.5px)');
		const s = 1 / middle.w;
		const [ox, oy] = [box.left, box.top];
		const at = (px: number, py: number) => [ox + s * (px - ox - middle.x * box.width), oy + s * (py - oy - middle.y * box.height)];
		expect(at(box.left + middle.x * box.width, box.top + middle.y * box.height)).toEqual([box.left, box.top]);
		expect(at(box.left + (middle.x + middle.w) * box.width, box.top + (middle.y + middle.h) * box.height)).toEqual([box.left + box.width, box.top + box.height]);
	});

	it('is cssTransform’s scale and shift when the stage is 16:9', () => {
		expect(boxTransform(topLeft, letterbox({ width: 1600, height: 900 }))).toEqual({ transform: 'scale(4) translate(0px, 0px)', origin: '0px 0px' });
		expect(boxTransform(middle, letterbox({ width: 1600, height: 900 })).transform).toBe('scale(2) translate(-400px, -225px)');
	});
});

describe('frameSize', () => {
	it('is the source itself when it is 16:9', () => {
		expect(frameSize(HD)).toEqual(HD);
		expect(frameSize(UHD)).toEqual(UHD);
	});

	it('pads other shapes out to 16:9 at their own resolution', () => {
		expect(frameSize({ width: 1440, height: 1080 })).toEqual(HD);
		expect(frameSize({ width: 2560, height: 1080 })).toEqual({ width: 2560, height: 1440 });
		expect(frameSize({ width: 1080, height: 1920 })).toEqual({ width: 3414, height: 1920 });
	});
});

describe('cropFilter', () => {
	it('crops a hold on whole even pixels of the source, then scales to 1080p', () => {
		expect(cropFilter({ start: middle, end: null }, HD, 90)).toBe('crop=960:540:480:270,scale=1920:1080:out_range=tv');
		expect(cropFilter({ start: middle, end: null }, UHD, 90)).toBe('crop=1920:1080:960:540,scale=1920:1080:out_range=tv');
		expect(cropFilter({ start: fitRect(3, 0.5, 0.5), end: null }, HD, 90)).toBe('crop=640:360:640:360,scale=1920:1080:out_range=tv');
		expect(cropFilter({ start: { x: 0.3337, y: 0.0013, w: 0.4167, h: 0.4167 }, end: null }, HD, 90)).toBe('crop=800:450:640:2,scale=1920:1080:out_range=tv');
	});

	it('pads footage of another shape to 16:9 first', () => {
		expect(cropFilter({ start: middle, end: null }, { width: 1440, height: 1080 }, 90)).toBe(
			'pad=1920:1080:(ow-iw)/2:(oh-ih)/2,crop=960:540:480:270,scale=1920:1080:out_range=tv'
		);
	});

	/** Where a move's perspective puts one corner of the picture on a part's frame `n`, from 0. perspective's `on` counts from 1. */
	function point(filter: string, name: string, size: { width: number; height: number }, n: number): number {
		const expr = filter.match(new RegExp(`${name}=([^:]+)`))![1];
		return new Function('W', 'H', 'on', `return ${expr}`)(size.width, size.height, n + 1);
	}

	it('moves every corner of the rect linearly over the part, to a fraction of a pixel', () => {
		const crop: Crop = { start: square(0, 0, 0.5), end: square(0.3, 0.2, 0.4) };
		const filter = cropFilter(crop, HD, 150);
		expect(filter).toMatch(/^perspective=.*:interpolation=cubic:eval=frame,scale=1920:1080:out_range=tv$/);
		const at = (n: number) => ['x0', 'y0', 'x1', 'y1', 'x2', 'y2', 'x3', 'y3'].map((k) => Math.round(point(filter, k, HD, n) * 1000) / 1000);
		expect(at(0)).toEqual([0, 0, 960, 0, 0, 540, 960, 540]);
		expect(at(150)).toEqual([576, 216, 1344, 216, 576, 648, 1344, 648]);
		const r = rectAt(crop, 37 / 150);
		expect(at(37)).toEqual([r.x * 1920, r.y * 1080, (r.x + r.w) * 1920, r.y * 1080, r.x * 1920, (r.y + r.h) * 1080, (r.x + r.w) * 1920, (r.y + r.h) * 1080].map((n) => Math.round(n * 1000) / 1000));
	});

	it('writes a pan as plain numbers where nothing changes', () => {
		const filter = cropFilter({ start: square(0, 0.25, 0.5), end: square(0.5, 0.25, 0.5) }, HD, 60);
		expect(filter).toContain('y0=H*(0.25)');
		expect(filter).toContain('x0=W*(0+0.5*(on-1)/60)');
	});
});

function square(x: number, y: number, w: number): Rect {
	return { x, y, w, h: w };
}

describe('effectiveHeight and zoomReadout', () => {
	it('counts the source rows under the rect', () => {
		expect(effectiveHeight(middle, HD)).toBe(540);
		expect(effectiveHeight(middle, UHD)).toBe(1080);
		expect(effectiveHeight(fitRect(1.5, 0.5, 0.5), HD)).toBe(720);
	});

	it('reads soft under 720 rows', () => {
		expect(zoomReadout(fitRect(1.5, 0.5, 0.5), HD)).toEqual({ text: '1.5× · 720 p', soft: false });
		expect(zoomReadout(middle, HD)).toEqual({ text: '2.0× · 540 p', soft: true });
		expect(zoomReadout(middle, UHD)).toEqual({ text: '2.0× · 1080 p', soft: false });
	});
});

describe('cropBadge', () => {
	it('names the zoom, or the zooms of a move', () => {
		expect(cropBadge({ start: middle, end: null })).toBe('2×');
		expect(cropBadge({ start: fitRect(1.5, 0.5, 0.5), end: middle })).toBe('1.5→2×');
		expect(cropBadge({ start: middle, end: moveRect(middle, 0.2, 0) })).toBe('2× pan');
	});
});

describe('cropLabel', () => {
	it('says a framing in words', () => {
		expect(cropLabel(null)).toBe('Full frame');
		expect(cropLabel({ start: middle, end: null })).toBe('Zoom 2×, held');
		expect(cropLabel({ start: fitRect(1.5, 0.5, 0.5), end: middle })).toBe('Zoom 1.5→2×');
	});
});

describe('cropSummary', () => {
	it('says a framing in a few words', () => {
		expect(cropSummary(null)).toBe('Full frame');
		expect(cropSummary({ start: middle, end: null })).toBe('2× hold');
		expect(cropSummary({ start: fitRect(1.5, 0.5, 0.5), end: middle })).toBe('1.5→2×');
		expect(cropSummary({ start: middle, end: moveRect(middle, 0.2, 0) })).toBe('2× pan');
	});
});

describe('parseRect and parseCrop', () => {
	it('reads a rect and evens out drift', () => {
		expect(parseRect(middle)).toEqual(middle);
		expect(parseRect({ x: '0.25', y: 0.25, w: 0.5, h: 0.5 })).toEqual(middle);
		expect(parseRect({ x: -0.0004, y: 0.5004, w: 0.50004, h: 0.4999 })).toEqual({ x: 0, y: 0.5, w: 0.5, h: 0.5 });
	});

	it('refuses a rect that is not 16:9, outside the frame, or past the zoom limits', () => {
		expect(parseRect({ x: 0, y: 0, w: 0.5, h: 0.6 })).toHaveProperty('error');
		expect(parseRect({ x: 0.6, y: 0, w: 0.5, h: 0.5 })).toHaveProperty('error');
		expect(parseRect({ x: 0, y: 0, w: 0.2, h: 0.2 })).toHaveProperty('error');
		expect(parseRect({ x: 0, y: 0, w: 1.2, h: 1.2 })).toHaveProperty('error');
		expect(parseRect({ x: 0, y: 0, w: 0.5 })).toHaveProperty('error');
		expect(parseRect(null)).toHaveProperty('error');
	});

	it('reads a crop: none, a hold, or a move', () => {
		expect(parseCrop(null)).toBeNull();
		expect(parseCrop(undefined)).toBeNull();
		expect(parseCrop({ start: middle })).toEqual({ start: middle, end: null });
		expect(parseCrop({ start: middle, end: topLeft })).toEqual({ start: middle, end: topLeft });
		expect(parseCrop({ start: middle, end: { x: 2 } })).toHaveProperty('error');
		expect(parseCrop(5)).toHaveProperty('error');
	});
});
