import type { SpriteIndex } from './ffmpeg.ts';

export type TileStyle = { width: number; height: number; size: string; position: string };

/** The column and row of the tile covering `seconds`, clamped to the sheet. */
function tileAt(index: SpriteIndex, seconds: number) {
	const i = Math.max(0, Math.min(index.count - 1, Math.floor(seconds / index.intervalS)));
	return { col: i % index.columns, row: Math.floor(i / index.columns), rows: Math.ceil(index.count / index.columns) };
}

/** CSS background for the sprite tile covering `seconds`, drawn `height` px tall. */
export function spriteTile(index: SpriteIndex, seconds: number, height: number): TileStyle {
	const scale = height / index.tileHeight;
	const width = index.tileWidth * scale;
	const { col, row } = tileAt(index, seconds);
	return {
		width,
		height,
		size: `${index.columns * width}px auto`,
		position: `${-col * width}px ${-row * height}px`
	};
}

/**
 * CSS background for the sprite tile covering `seconds` in percentages, so it fills a box of any
 * size that has the tile's aspect ratio. The sheet is exactly `columns` by `rows` tiles.
 */
export function fluidTile(index: SpriteIndex, seconds: number): { aspect: string; size: string; position: string } {
	const { col, row, rows } = tileAt(index, seconds);
	const percent = (k: number, n: number) => (n > 1 ? (k / (n - 1)) * 100 : 0);
	return {
		aspect: `${index.tileWidth} / ${index.tileHeight}`,
		size: `${index.columns * 100}% ${rows * 100}%`,
		position: `${percent(col, index.columns)}% ${percent(row, rows)}%`
	};
}
