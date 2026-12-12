import { describe, expect, it } from 'vitest';
import { exportFileName, slug } from './exportName.ts';

describe('exportFileName', () => {
	const score = { actionLabel: 'Score', points: 3, playerName: 'Liam' };
	const assist = { actionLabel: 'Assist', points: null, playerName: 'Ben' };

	it('pads the index, uses the session clock, and lists the tags', () => {
		expect(exportFileName(3, 12, 263.6, [score, assist])).toBe('03-04-23-score3-liam_assist-ben.mp4');
	});

	it('leaves out tags when there are none and pads to the clip count', () => {
		expect(exportFileName(7, 140, 3725, [])).toBe('007-1-02-05.mp4');
	});

	it('keeps an untagged player and an action with no player readable', () => {
		expect(exportFileName(1, 1, 5, [{ actionLabel: 'Block', points: null, playerName: null }])).toBe('01-00-05-block.mp4');
		expect(exportFileName(1, 1, 5, [{ actionLabel: 'Score', points: null, playerName: 'José Ñ' }])).toBe('01-00-05-score-jose-n.mp4');
	});
});

describe('slug', () => {
	it('keeps letters and digits, hyphenated', () => {
		expect(slug('  Hoover Rec #2 ')).toBe('hoover-rec-2');
	});
});
