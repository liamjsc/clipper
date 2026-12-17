import { describe, expect, it } from 'vitest';
import { exportFileName, exportFolder, slug } from './exportName.ts';

describe('exportFolder', () => {
	it('is the date, with the name when someone gave one', () => {
		expect(exportFolder({ date: '2026-07-09', name: null })).toBe('2026-07-09');
		expect(exportFolder({ date: '2026-07-09', name: 'Second run' })).toBe('2026-07-09-second-run');
		expect(exportFolder({ date: '2026-07-09', name: '!!!' })).toBe('2026-07-09');
	});
});

describe('exportFileName', () => {
	const assist = { actionLabel: 'Assist', playerId: 1, playerName: 'Linh' };
	const score = { actionLabel: 'Score', playerId: 2, playerName: 'John T' };

	it('pads the index, uses the session clock, and slugs the players and actions with "to" for the arrow', () => {
		expect(exportFileName(3, 12, 263.6, [assist, score])).toBe('03-04-23-linh-to-john-assist-score.mp4');
	});

	it('leaves out the name when there are no tags and pads to the clip count', () => {
		expect(exportFileName(7, 140, 3725, [])).toBe('007-1-02-05.mp4');
	});

	it('keeps an action with no player and an accented name readable', () => {
		expect(exportFileName(1, 1, 5, [{ actionLabel: 'Block', playerId: null, playerName: null }])).toBe('01-00-05-block.mp4');
		expect(exportFileName(1, 1, 5, [{ actionLabel: 'Score', playerId: 3, playerName: 'José Ñ' }])).toBe('01-00-05-jose-score.mp4');
	});

	it('names players as the session does', () => {
		const names = new Map([[2, 'John T']]);
		expect(exportFileName(1, 1, 5, [score], names)).toBe('01-00-05-john-t-score.mp4');
	});
});

describe('slug', () => {
	it('keeps letters and digits, hyphenated', () => {
		expect(slug('  Hoover Rec #2 ')).toBe('hoover-rec-2');
	});
});
