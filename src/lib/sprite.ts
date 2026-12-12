import type { SpriteIndex } from './ffmpeg.ts';

export type TileStyle = { width: number; height: number; size: string; position: string };

/** CSS background for the sprite tile covering `seconds`, drawn `height` px tall. */
export function spriteTile(index: SpriteIndex, seconds: number, height: number): TileStyle {
	const scale = height / index.tileHeight;
	const width = index.tileWidth * scale;
	const i = Math.max(0, Math.min(index.count - 1, Math.floor(seconds / index.intervalS)));
	const col = i % index.columns;
	const row = Math.floor(i / index.columns);
	return {
		width,
		height,
		size: `${index.columns * width}px auto`,
		position: `${-col * width}px ${-row * height}px`
	};
}
