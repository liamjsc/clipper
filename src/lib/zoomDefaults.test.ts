import { describe, expect, it } from 'vitest';
import { fitRect } from './crop.ts';
import { parseZoomDefault, presetOf, setZoomDefault, zoomDefault } from './zoomDefaults.ts';

const halfCourt = fitRect(1.5, 0.3, 0.6);
const paint = fitRect(2, 0.7, 0.5);

describe('zoomDefault', () => {
	it('reads a saved preset', () => {
		expect(zoomDefault({ '1.5': halfCourt }, 1.5)).toEqual(halfCourt);
	});

	it('is null for a preset the video has not saved, or a video with none', () => {
		expect(zoomDefault({ '1.5': halfCourt }, 2)).toBeNull();
		expect(zoomDefault(null, 1.5)).toBeNull();
	});
});

describe('setZoomDefault', () => {
	it('saves one preset and keeps the others', () => {
		expect(setZoomDefault(null, 1.5, halfCourt)).toEqual({ '1.5': halfCourt });
		expect(setZoomDefault({ '1.5': halfCourt }, 2, paint)).toEqual({ '1.5': halfCourt, '2': paint });
	});

	it('replaces a saved preset', () => {
		const other = fitRect(1.5, 0.5, 0.5);
		expect(setZoomDefault({ '1.5': halfCourt, '2': paint }, 1.5, other)).toEqual({ '1.5': other, '2': paint });
	});

	it('clears one preset, and is null once none is left', () => {
		expect(setZoomDefault({ '1.5': halfCourt, '2': paint }, 1.5, null)).toEqual({ '2': paint });
		expect(setZoomDefault({ '2': paint }, 2, null)).toBeNull();
		expect(setZoomDefault(null, 3, null)).toBeNull();
	});

	it('leaves the defaults it was given alone', () => {
		const defaults = { '1.5': halfCourt };
		setZoomDefault(defaults, 1.5, null);
		expect(defaults).toEqual({ '1.5': halfCourt });
	});
});

describe('presetOf', () => {
	it('is the preset a rect is within 0.1 of, as the readout shows its zoom', () => {
		expect(presetOf(fitRect(1.5, 0.5, 0.5))).toBe(1.5);
		expect(presetOf(fitRect(1.4, 0.5, 0.5))).toBe(1.5);
		expect(presetOf(fitRect(1.6, 0.5, 0.5))).toBe(1.5);
		expect(presetOf(fitRect(2.1, 0.5, 0.5))).toBe(2);
		expect(presetOf(fitRect(2.9, 0.5, 0.5))).toBe(3);
	});

	it('is null for a zoom near no preset', () => {
		expect(presetOf(fitRect(1, 0.5, 0.5))).toBeNull();
		expect(presetOf(fitRect(1.7, 0.5, 0.5))).toBeNull();
		expect(presetOf(fitRect(2.5, 0.5, 0.5))).toBeNull();
		expect(presetOf(fitRect(4, 0.5, 0.5))).toBeNull();
	});
});

describe('parseZoomDefault', () => {
	it('reads a preset and its rect', () => {
		expect(parseZoomDefault({ zoom: 1.5, rect: halfCourt })).toEqual({ zoom: 1.5, rect: halfCourt });
		expect(parseZoomDefault({ zoom: 2, rect: paint })).toEqual({ zoom: 2, rect: paint });
	});

	it('reads a null rect as clearing the preset', () => {
		expect(parseZoomDefault({ zoom: 3, rect: null })).toEqual({ zoom: 3, rect: null });
	});

	it('refuses a zoom that is not a preset', () => {
		expect(parseZoomDefault({ zoom: 2.5, rect: null })).toEqual({ error: 'Zoom is 1.5, 2, 3' });
		expect(parseZoomDefault({ rect: halfCourt })).toHaveProperty('error');
	});

	it('refuses a bad rect the way a crop does', () => {
		expect(parseZoomDefault({ zoom: 1.5, rect: { x: 0.5, y: 0.5, w: 0.6667, h: 0.6667 } })).toEqual({ error: 'A rect stays inside the frame' });
		expect(parseZoomDefault({ zoom: 1.5, rect: { x: 0, y: 0, w: 0.6, h: 0.5 } })).toHaveProperty('error');
		expect(parseZoomDefault({ zoom: 1.5 })).toEqual({ error: 'A rect needs x, y, w, and h' });
	});

	it('refuses a rect at another zoom than its preset', () => {
		expect(parseZoomDefault({ zoom: 1.5, rect: paint })).toEqual({ error: 'A 1.5× default is a rect within 0.1 of 1.5×' });
	});
});
