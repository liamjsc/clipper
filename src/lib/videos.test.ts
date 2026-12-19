import { describe, expect, it } from 'vitest';
import { deleteQuestion } from './videos.ts';

describe('deleteQuestion', () => {
	it('names the file and counts the clips that go with it', () => {
		expect(deleteQuestion('GX010042.MP4', 2)).toBe('Delete GX010042.MP4 and its 2 clips?\n\nThe video file goes to the Trash. Exported clips and rendered highlights stay.');
		expect(deleteQuestion('GX010042.MP4', 1)).toMatch(/^Delete GX010042.MP4 and its 1 clip\?/);
		expect(deleteQuestion('GX020042.MP4', 0)).toMatch(/^Delete GX020042.MP4\? It has no clips\./);
	});
});
