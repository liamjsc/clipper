import { describe, expect, it } from 'vitest';
import { chipCount, clipsUrl, filterClips, highlightsUrl, NO_QUERY, readClipQuery, sortClipsBy, type CardTag, type ClipCard, type ClipQuery } from './clipFilter.ts';

const THURSDAY = '2026-07-09';
const FRIDAY = '2026-12-11';
const ANDREW = 11;
const LINH = 14;

const tag = (playerId: number | null, playerName: string | null, actionKey: string, actionLabel: string): CardTag => ({ playerId, playerName, actionKey, actionLabel });
const andrew = (key: string, label: string) => tag(ANDREW, 'Andrew Haviland', key, label);
const linh = (key: string, label: string) => tag(LINH, 'Linh', key, label);

function card(id: number, sessionId: number, sessionDate: string, order: number, inS: number, outS: number, name: string, tags: CardTag[] = [], sourceId = sessionId * 10): ClipCard {
	return { id, n: order + 1, name, title: name, sessionId, sessionDate, order, sourceId, fileName: `GX0${sourceId}.MP4`, fps: 30, sourceDurationS: 600, inS, outS, crop: null, sprite: null, state: 'ready', playable: true, tags };
}

const clips = [
	card(1, 1, THURSDAY, 0, 10, 14, 'Andrew · Steal', [andrew('t', 'Steal')]),
	card(2, 1, THURSDAY, 1, 30, 38, 'Linh → Andrew · Assist, Score', [linh('a', 'Assist'), andrew('s', 'Score')]),
	card(3, 3, FRIDAY, 0, 5, 7, 'Clip 1 · Free throw', [tag(null, null, 'f', 'Free throw')], 31),
	card(4, 3, FRIDAY, 1, 50, 56, 'Linh · Steal', [linh('t', 'Steal')], 32),
	card(5, 3, FRIDAY, 2, 80, 84, 'Clip 3', [], 32)
];
const ids = (cs: readonly { id: number }[]) => cs.map((c) => c.id);
const q = (query: Partial<ClipQuery>): ClipQuery => ({ ...NO_QUERY, ...query });

describe('filterClips', () => {
	it('keeps every clip for an empty query', () => {
		expect(ids(filterClips(clips, NO_QUERY))).toEqual([1, 2, 3, 4, 5]);
	});

	it('keeps the chosen sessions and videos', () => {
		expect(ids(filterClips(clips, q({ sessionIds: [3] })))).toEqual([3, 4, 5]);
		expect(ids(filterClips(clips, q({ videoIds: [32] })))).toEqual([4, 5]);
		expect(ids(filterClips(clips, q({ sessionIds: [1], videoIds: [32] })))).toEqual([]);
	});

	it('needs one tag with both a chosen player and a chosen action, as Highlights does', () => {
		expect(ids(filterClips(clips, q({ playerIds: [ANDREW], actionKeys: ['t'] })))).toEqual([1]);
		expect(ids(filterClips(clips, q({ playerIds: [LINH], actionKeys: ['s'] })))).toEqual([]);
		expect(ids(filterClips(clips, q({ playerIds: [LINH] })))).toEqual([2, 4]);
		expect(ids(filterClips(clips, q({ actionKeys: ['t', 'f'] })))).toEqual([1, 3, 4]);
	});

	it('finds every typed word in the name, a full player name, or an action, whatever the case', () => {
		expect(ids(filterClips(clips, q({ text: 'haviland' })))).toEqual([1, 2]);
		expect(ids(filterClips(clips, q({ text: 'STEAL' })))).toEqual([1, 4]);
		expect(ids(filterClips(clips, q({ text: ' linh  score ' })))).toEqual([2]);
		expect(ids(filterClips(clips, q({ text: 'clip 3' })))).toEqual([5]);
		expect(ids(filterClips(clips, q({ text: 'dunk' })))).toEqual([]);
	});
});

describe('chipCount', () => {
	it('counts what a chip would show with it alone picked in its group', () => {
		const query = q({ sessionIds: [1], playerIds: [LINH] });
		expect(chipCount(clips, query, { playerIds: [ANDREW] })).toBe(2);
		expect(chipCount(clips, query, { sessionIds: [3] })).toBe(1);
		expect(chipCount(clips, query, { actionKeys: ['a'] })).toBe(1);
		expect(chipCount(clips, query, { actionKeys: ['s'] })).toBe(0);
	});
});

describe('sortClipsBy', () => {
	it('puts the latest session first, its last clip first', () => {
		expect(ids(sortClipsBy(clips, 'newest'))).toEqual([5, 4, 3, 2, 1]);
		expect(ids(sortClipsBy(clips, 'oldest'))).toEqual([1, 2, 3, 4, 5]);
	});

	it('sorts by length, newest first among equal lengths', () => {
		expect(ids(sortClipsBy(clips, 'longest'))).toEqual([2, 4, 5, 1, 3]);
		expect(ids(sortClipsBy(clips, 'shortest'))).toEqual([3, 5, 1, 4, 2]);
	});

	it('breaks a tie between two sessions on one date by the newer session', () => {
		const same = [card(7, 6, FRIDAY, 0, 0, 1, 'a'), card(8, 9, FRIDAY, 0, 0, 1, 'b')];
		expect(ids(sortClipsBy(same, 'newest'))).toEqual([8, 7]);
	});
});

describe('the Clips page URL', () => {
	it('carries a query and sort and reads them back', () => {
		const query = q({ sessionIds: [3, 1], playerIds: [LINH], actionKeys: ['t'], videoIds: [32], text: 'steal' });
		const url = clipsUrl(query, 'longest');
		expect(url).toBe('/clips?session=3&session=1&player=14&action=t&video=32&q=steal&sort=longest');
		expect(readClipQuery(new URL(url, 'http://x').searchParams)).toEqual({ query, sort: 'longest' });
	});

	it('leaves out the defaults', () => {
		expect(clipsUrl({})).toBe('/clips');
		expect(clipsUrl({ playerIds: [LINH], text: '  ' }, 'newest')).toBe('/clips?player=14');
	});

	it('drops ids that are not ids and a sort it does not know', () => {
		const read = readClipQuery(new URLSearchParams('session=x&session=2.5&player=-1&player=7&video=&sort=random'));
		expect(read).toEqual({ query: q({ playerIds: [7] }), sort: 'newest' });
	});
});

describe('highlightsUrl', () => {
	it('carries sessions, players, and actions, and leaves the video, text, and sort behind', () => {
		const query = q({ sessionIds: [3], playerIds: [LINH, ANDREW], actionKeys: ['s'], videoIds: [32], text: 'steal' });
		expect(highlightsUrl(query)).toBe('/highlights?session=3&player=14&player=11&action=s');
		expect(highlightsUrl(q({ videoIds: [32], text: 'steal' }))).toBe('/highlights');
	});
});
