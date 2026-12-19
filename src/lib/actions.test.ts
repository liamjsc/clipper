import { describe, expect, it } from 'vitest';
import { parseAction } from './actions.ts';

const others = [
	{ id: 1, key: 's', label: 'Score' },
	{ id: 2, key: 'm', label: 'Move' }
];

describe('parseAction', () => {
	it('lowercases the key and trims the name', () => {
		expect(parseAction({ key: ' D ', label: ' Dunk ' }, others)).toEqual({ key: 'd', label: 'Dunk', padBeforeS: null, padAfterS: null });
	});

	it("reads reel padding in seconds, blank for the reel's", () => {
		expect(parseAction({ key: 'f', label: 'Free throw', padBeforeS: '0.5', padAfterS: ' 0.25 ' }, others)).toEqual({
			key: 'f',
			label: 'Free throw',
			padBeforeS: 0.5,
			padAfterS: 0.25
		});
		expect(parseAction({ key: 'f', label: 'Free throw', padBeforeS: '0', padAfterS: '' }, others)).toMatchObject({ padBeforeS: 0, padAfterS: null });
	});

	it('refuses reel padding outside 0 to 10 seconds', () => {
		const error = "Highlight padding is 0 to 10 seconds, or blank for the highlight's.";
		expect(parseAction({ key: 'f', label: 'Free throw', padBeforeS: '-1' }, others)).toEqual({ error });
		expect(parseAction({ key: 'f', label: 'Free throw', padAfterS: '10.5' }, others)).toEqual({ error });
		expect(parseAction({ key: 'f', label: 'Free throw', padAfterS: 'tight' }, others)).toEqual({ error });
	});

	it('refuses a key another action holds', () => {
		expect(parseAction({ key: 's', label: 'Shot' }, others)).toEqual({ error: 'S is already Score.' });
	});

	it('refuses the letters the editor uses', () => {
		expect(parseAction({ key: 'k', label: 'Kick' }, others)).toEqual({ error: 'K is play and pause in the editor.' });
		expect(parseAction({ key: 'e', label: 'Euro step' }, others)).toEqual({ error: 'E is edit clip in the editor.' });
	});

	it('needs one letter and a name', () => {
		expect(parseAction({ key: 'ab', label: 'Dunk' }, others)).toEqual({ error: 'An action key is one letter, A to Z.' });
		expect(parseAction({ key: '4', label: 'Dunk' }, others)).toEqual({ error: 'An action key is one letter, A to Z.' });
		expect(parseAction({ key: 'd', label: '  ' }, others)).toEqual({ error: 'An action needs a name.' });
	});
});
