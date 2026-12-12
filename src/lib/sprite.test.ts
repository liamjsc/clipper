import { describe, expect, it } from 'vitest';
import { spriteIndex } from './ffmpeg.ts';
import { spriteTile } from './sprite.ts';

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
