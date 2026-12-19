import { parseRect, zoomStep, type Rect } from './crop.ts';

/** The zooms the framing presets jump to. */
export const ZOOM_PRESETS = [1.5, 2, 3] as const;
export type ZoomPreset = (typeof ZOOM_PRESETS)[number];

/**
 * A video's saved rect for each preset, any subset, as `sources.zoom_defaults` holds it:
 * `{ "1.5": Rect, "2": Rect }`. One file is one camera angle, so every clip in it and every line
 * cut from them snaps to the same rect.
 */
export type ZoomDefaults = Partial<Record<`${ZoomPreset}`, Rect>>;

/** A rect counts as a preset when its zoom is this close to it. */
const NEAR = 0.1;

/** A preset's saved rect, or null when the video has none. */
export function zoomDefault(defaults: ZoomDefaults | null, zoom: ZoomPreset): Rect | null {
	return defaults?.[`${zoom}`] ?? null;
}

/** The defaults with `zoom` saved as `rect`, or cleared when `rect` is null. Null once no preset is saved. */
export function setZoomDefault(defaults: ZoomDefaults | null, zoom: ZoomPreset, rect: Rect | null): ZoomDefaults | null {
	const next: ZoomDefaults = { ...defaults };
	if (rect) next[`${zoom}`] = rect;
	else delete next[`${zoom}`];
	return Object.keys(next).length ? next : null;
}

/**
 * The preset a rect's zoom is within 0.1 of, the level Set saves it under, or null when it is near
 * none. It reads the zoom as the readout shows it, so a rect the readout calls 1.4× is a 1.5×.
 */
export function presetOf(r: Rect): ZoomPreset | null {
	const z = zoomStep(r);
	return ZOOM_PRESETS.find((p) => Math.abs(z - p) <= NEAR + 1e-9) ?? null;
}

/** Reads `{ zoom, rect }` from a request: a preset, and a rect at about that zoom, or null to clear it. */
export function parseZoomDefault(input: unknown): { zoom: ZoomPreset; rect: Rect | null } | { error: string } {
	const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
	const zoom = ZOOM_PRESETS.find((p) => p === Number(o.zoom));
	if (zoom === undefined) return { error: `Zoom is ${ZOOM_PRESETS.join(', ')}` };
	if (o.rect === null) return { zoom, rect: null };
	const rect = parseRect(o.rect);
	if ('error' in rect) return rect;
	if (presetOf(rect) !== zoom) return { error: `A ${zoom}× default is a rect within ${NEAR} of ${zoom}×` };
	return { zoom, rect };
}
