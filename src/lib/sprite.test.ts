import { describe, expect, it } from 'vitest';
import { spriteIndex } from './ffmpeg.ts';
import { fluidTile, spriteTile } from './sprite.ts';

const index = spriteIndex(75, 1920, 1080);

describe('spriteTile', () => {
	it('finds the tile for a second and scales it', () => {
		expect(spriteTile(index, 0, 90)).toEqual({ width: 160, height: 90, size: '1600px auto', position: '0px 0px' });
		expect(spriteTile(index, 23.9, 45)).toEqual({ width: 80, height: 45, size: '800px auto', position: '-240px -90px' });
	});

	it('clamps to the first and last tile', () => {
		expect(spriteTile(index, -3, 90).position).toBe('0px 0px');
		expect(spriteTile(index, 75, 90).position).toBe('-640px -630px');
	});
});

describe('fluidTile', () => {
	it('places a tile by its share of the sheet, which is 10 tiles across and 8 down for 75 s', () => {
		expect(fluidTile(index, 0)).toEqual({ aspect: '160 / 90', size: '1000% 800%', position: '0% 0%' });
		expect(fluidTile(index, 23.9)).toEqual({ aspect: '160 / 90', size: '1000% 800%', position: `${(3 / 9) * 100}% ${(2 / 7) * 100}%` });
		expect(fluidTile(index, 75).position).toBe(`${(4 / 9) * 100}% 100%`);
	});

	it('keeps a sheet of one row at the top', () => {
		expect(fluidTile(spriteIndex(4, 1920, 1080), 3).position).toBe(`${(3 / 9) * 100}% 0%`);
	});
});
