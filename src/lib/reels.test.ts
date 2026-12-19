import { describe, expect, it } from 'vitest';
import { formatLength } from './format.ts';
import {
	ALL_CLIPS,
	clipPadding,
	copyName,
	fillSummary,
	matchClips,
	offlineFiles,
	offlineNote,
	orderClips,
	padSpan,
	parseReelSpec,
	partFrames,
	reelDates,
	reelDuration,
	reelFileName,
	reelLines,
	reelName,
	reelSlug,
	reelSpecOf,
	DEFAULT_SPEC,
	parsePadding,
	type ReelCandidate,
	type ReelTag
} from './reels.ts';

const NTSC = 30000 / 1001;
const THURSDAY = '2026-07-09';
const FRIDAY = '2026-12-11';

const tag = (playerId: number | null, playerName: string | null, actionKey: string, padBeforeS: number | null = null, padAfterS: number | null = null): ReelTag => ({
	playerId,
	playerName,
	actionKey,
	padBeforeS,
	padAfterS
});

function clip(id: number, sessionId: number, n: number, inS: number, outS: number, tags: ReelTag[] = []): ReelCandidate {
	return {
		id,
		sessionId,
		sessionDate: sessionId === 1 ? THURSDAY : FRIDAY,
		order: n,
		name: `Clip ${n}`,
		sourceId: sessionId === 1 ? 1 : 5,
		sourceDurationS: 1317.783133,
		sourceFps: NTSC,
		inS,
		outS,
		crop: null,
		tags
	};
}

const liam = tag(7, 'Liam', 's');
const andrewSteal = tag(11, 'Andrew Haviland', 't');
const andrewScore = tag(11, 'Andrew Haviland', 's');
const clips = [
	clip(9, 3, 2, 400.033, 404.104, [andrewSteal]),
	clip(3, 1, 1, 263.597, 268.535, [liam, tag(8, 'Ben', 'a')]),
	clip(4, 1, 2, 592.992, 597.997, [tag(8, 'Ben', 's'), tag(9, 'Dave', 'a')]),
	clip(5, 1, 3, 922.422, 927.427, [tag(9, 'Dave', 'b')]),
	clip(8, 3, 1, 153.687, 159.893, [tag(10, 'dan thompson', 's')]),
	clip(15, 3, 8, 345.011, 350.317, [andrewScore]),
	clip(10, 3, 3, 792.692, 804.17)
];
const ids = (cs: readonly { id: number }[]) => cs.map((c) => c.id);

describe('matchClips', () => {
	it('keeps every clip with an empty filter, untagged ones included', () => {
		expect(ids(matchClips(ALL_CLIPS, clips))).toEqual([9, 3, 4, 5, 8, 15, 10]);
	});

	it('keeps a session’s clips', () => {
		expect(ids(matchClips({ ...ALL_CLIPS, sessionIds: [1] }, clips))).toEqual([3, 4, 5]);
	});

	it('keeps clips where a chosen player has a tag', () => {
		expect(ids(matchClips({ ...ALL_CLIPS, playerIds: [11] }, clips))).toEqual([9, 15]);
		expect(ids(matchClips({ ...ALL_CLIPS, playerIds: [8, 9] }, clips))).toEqual([3, 4, 5]);
	});

	it('needs the chosen player and the chosen action on the same tag', () => {
		expect(ids(matchClips({ ...ALL_CLIPS, playerIds: [11], actionKeys: ['t'] }, clips))).toEqual([9]);
		expect(ids(matchClips({ ...ALL_CLIPS, playerIds: [7], actionKeys: ['a'] }, clips))).toEqual([]);
		expect(ids(matchClips({ ...ALL_CLIPS, actionKeys: ['s'] }, clips))).toEqual([3, 4, 8, 15]);
	});

	it('combines sessions with players', () => {
		expect(ids(matchClips({ ...ALL_CLIPS, sessionIds: [1], playerIds: [11] }, clips))).toEqual([]);
		expect(ids(matchClips({ ...ALL_CLIPS, sessionIds: [3], actionKeys: ['s'] }, clips))).toEqual([8, 15]);
	});
});

describe('padSpan', () => {
	it('widens the span by the padding on whole source frames', () => {
		const span = padSpan(clip(3, 1, 1, 263.597, 268.535), 1.5, 1.5);
		expect(span).toEqual({ inS: 262.095, outS: 270.036 });
		expect(Math.abs(span.inS * NTSC - Math.round(span.inS * NTSC))).toBeLessThan(0.05);
	});

	it('clamps to the start and end of the source file', () => {
		expect(padSpan({ inS: 0.5, outS: 3, sourceDurationS: 75, sourceFps: 60 }, 1.5, 1.5)).toEqual({ inS: 0, outS: 4.5 });
		expect(padSpan({ inS: 72, outS: 74.5, sourceDurationS: 75, sourceFps: 60 }, 1.5, 1.5)).toEqual({ inS: 70.5, outS: 75 });
		expect(padSpan({ inS: 1316, outS: 1317.5, sourceDurationS: 1317.783133, sourceFps: NTSC }, 0, 3).outS).toBe(1317.783);
	});

	it('leaves the span alone with no padding', () => {
		expect(padSpan({ inS: 29.983, outS: 34, sourceDurationS: 75, sourceFps: 60 }, 0, 0)).toEqual({ inS: 29.983, outS: 34 });
	});
});

describe('clipPadding', () => {
	const reel = { padBeforeS: 1, padAfterS: 0.5 };
	const freeThrow = (playerId: number | null, playerName: string | null) => tag(playerId, playerName, 'f', 0.5, 0.25);

	it("takes the reel's padding when no tagged action has its own", () => {
		expect(clipPadding([liam, tag(8, 'Ben', 'a')], reel)).toEqual({ padBeforeS: 1, padAfterS: 0.5 });
		expect(clipPadding([], reel)).toEqual({ padBeforeS: 1, padAfterS: 0.5 });
	});

	it("takes a tagged action's own padding over the reel's, tighter or wider", () => {
		expect(clipPadding([freeThrow(7, 'Liam')], reel)).toEqual({ padBeforeS: 0.5, padAfterS: 0.25 });
		expect(clipPadding([liam, freeThrow(7, 'Liam')], reel)).toEqual({ padBeforeS: 0.5, padAfterS: 0.25 });
		expect(clipPadding([tag(7, 'Liam', 'd', 3, 2)], reel)).toEqual({ padBeforeS: 3, padAfterS: 2 });
	});

	it('takes the smallest of the own paddings on each side', () => {
		expect(clipPadding([tag(7, 'Liam', 'd', 3, 2), freeThrow(7, 'Liam')], reel)).toEqual({ padBeforeS: 0.5, padAfterS: 0.25 });
		expect(clipPadding([tag(7, 'Liam', 'd', 0, 2), freeThrow(7, 'Liam')], reel)).toEqual({ padBeforeS: 0, padAfterS: 0.25 });
	});

	it("pads each side from the actions that set it, and the reel's padding fills a side none set", () => {
		expect(clipPadding([tag(7, 'Liam', 'x', 0.2, null), tag(8, 'Ben', 'y', null, 3)], reel)).toEqual({ padBeforeS: 0.2, padAfterS: 3 });
		expect(clipPadding([tag(7, 'Liam', 'x', 0.2, null)], reel)).toEqual({ padBeforeS: 0.2, padAfterS: 0.5 });
	});

	it('counts a tag with no player', () => {
		expect(clipPadding([freeThrow(null, null)], reel)).toEqual({ padBeforeS: 0.5, padAfterS: 0.25 });
	});
});

describe('orderClips', () => {
	it('orders by session start, then clip number', () => {
		expect(ids(orderClips(clips, 'time'))).toEqual([3, 4, 5, 8, 9, 10, 15]);
	});

	it('groups by the first tag’s player, a chosen player first, and puts clips with no player last', () => {
		expect(ids(orderClips(clips, 'player'))).toEqual([9, 15, 4, 8, 5, 3, 10]);
		const both = [clip(3, 1, 1, 263.597, 268.535, [liam, tag(8, 'Ben', 'a')]), clip(4, 1, 2, 592.992, 597.997, [tag(8, 'Ben', 's')])];
		expect(ids(orderClips(both, 'player', { ...ALL_CLIPS, playerIds: [8] }))).toEqual([3, 4]);
		expect(ids(orderClips(both, 'player'))).toEqual([4, 3]);
	});

	it('shuffles the same clips the same way every time', () => {
		const once = ids(orderClips(clips, 'shuffle'));
		expect(ids(orderClips([...clips].reverse(), 'shuffle'))).toEqual(once);
		expect([...once].sort((a, b) => a - b)).toEqual([3, 4, 5, 8, 9, 10, 15]);
		expect(once).not.toEqual([3, 4, 5, 8, 9, 10, 15]);
	});
});

describe('reelLines', () => {
	it('drops removed clips, lists them apart, and pads the rest in order', () => {
		const spec = { ...DEFAULT_SPEC, padBeforeS: 1.5, padAfterS: 1.5, filter: { ...ALL_CLIPS, sessionIds: [1], excludeClipIds: [4] } };
		const { lines, removed } = reelLines(spec, clips);
		expect(lines.map((l) => [l.clip.id, l.inS, l.outS])).toEqual([
			[3, 262.095, 270.036],
			[5, 920.92, 928.928]
		]);
		expect(ids(removed)).toEqual([4]);
	});

	it("pads a clip by its tagged actions' own padding where they have one", () => {
		const at = (id: number, inS: number, tags: ReelTag[]) => ({ ...clip(id, 1, id, inS, inS + 4, tags), sourceDurationS: 75, sourceFps: 60 });
		const score = at(1, 10, [tag(7, 'Liam', 's')]);
		const freeThrow = at(2, 30, [tag(null, null, 'f', 0.5, 0.25)]);
		const { lines } = reelLines(DEFAULT_SPEC, [score, freeThrow]);
		expect(lines.map((l) => [l.clip.id, l.inS, l.outS])).toEqual([
			[1, 9, 14.5],
			[2, 29.5, 34.25]
		]);
	});
});

describe('reelDuration', () => {
	it('adds up each part on whole 30 fps frames', () => {
		expect(partFrames(262.095, 270.036)).toBe(238);
		expect(reelDuration([{ inS: 0, outS: 4.5 }], 0)).toBe(4.5);
		expect(reelDuration([{ inS: 262.095, outS: 270.036 }, { inS: 0, outS: 4.5 }], 0)).toBe((238 + 135) / 30);
		expect(reelDuration([], 0)).toBe(0);
	});

	it('adds the opening title', () => {
		expect(reelDuration([{ inS: 262.095, outS: 270.036 }], 2)).toBe((60 + 238) / 30);
		expect(reelDuration([{ inS: 0, outS: 4.5 }], 1.5)).toBe(6);
	});
});

describe('reelName', () => {
	const known = {
		sessions: [
			{ id: 1, name: 'Thursday, July 9, 2026' },
			{ id: 3, name: 'Friday, December 11, 2026' }
		],
		players: [
			{ id: 11, name: 'Andrew Haviland' },
			{ id: 8, name: 'Ben' },
			{ id: 10, name: 'dan thompson' },
			{ id: 9, name: 'Dave' }
		],
		actions: [
			{ key: 's', label: 'Score' },
			{ key: 't', label: 'Steal' }
		]
	};
	const name = (f: Partial<typeof ALL_CLIPS>) => reelName({ ...ALL_CLIPS, ...f }, known);

	it('names the plan’s three examples', () => {
		expect(name({ sessionIds: [1] })).toBe('Thursday, July 9, 2026 highlights');
		expect(name({ playerIds: [11] })).toBe('Andrew highlights');
		expect(name({ playerIds: [11], actionKeys: ['t'] })).toBe('Andrew · Steals');
	});

	it('adds one session, lists a few players, and counts many', () => {
		expect(name({ sessionIds: [3], playerIds: [11] })).toBe('Andrew highlights · Friday, December 11, 2026');
		expect(name({ playerIds: [11, 8] })).toBe('Andrew & Ben highlights');
		expect(name({ playerIds: [11, 8, 10] })).toBe('Andrew, Ben & Dan highlights');
		expect(name({ playerIds: [11, 8, 10, 9] })).toBe('4 players highlights');
		expect(name({ actionKeys: ['s', 't'] })).toBe('Scores & Steals');
		expect(name({ sessionIds: [1, 3] })).toBe('Thursday, July 9, 2026 & Friday, December 11, 2026 highlights');
		expect(name({})).toBe('Highlights');
	});
});

describe('reelDates', () => {
	it('spells out one session’s day', () => {
		expect(reelDates([THURSDAY])).toBe('Thursday, July 9, 2026');
		expect(reelDates([THURSDAY, THURSDAY])).toBe('Thursday, July 9, 2026');
	});

	it('joins two days and spans more', () => {
		expect(reelDates([FRIDAY, THURSDAY])).toBe('July 9 and December 11, 2026');
		expect(reelDates([THURSDAY, '2026-12-06', FRIDAY])).toBe('July 9 to December 11, 2026');
		expect(reelDates(['2025-12-30', THURSDAY])).toBe('December 30, 2025 and July 9, 2026');
		expect(reelDates([])).toBe('');
	});
});

describe('reelFileName', () => {
	it('slugs the name and adds the local date', () => {
		expect(reelSlug('Andrew · Steals')).toBe('andrew-steals');
		expect(reelSlug('Café run!')).toBe('cafe-run');
		expect(reelSlug('···')).toBe('reel');
		expect(reelFileName('Thursday night run highlights', new Date(2026, 11, 12, 23, 30), () => false)).toBe('thursday-night-run-highlights-20261212.mp4');
	});

	it('counts up past names in use', () => {
		const used = new Set(['andrew-highlights-20261212.mp4', 'andrew-highlights-20261212-2.mp4']);
		expect(reelFileName('Andrew highlights', new Date(2026, 11, 12), (f) => used.has(f))).toBe('andrew-highlights-20261212-3.mp4');
	});
});

describe('parsePadding', () => {
	const current = { padBeforeS: 1, padAfterS: 0.5 };

	it('reads both sides, and keeps the current one for a side left out', () => {
		expect(parsePadding({ padBeforeS: 2, padAfterS: '1.5' }, current)).toEqual({ padBeforeS: 2, padAfterS: 1.5 });
		expect(parsePadding({ padAfterS: 0 }, current)).toEqual({ padBeforeS: 1, padAfterS: 0 });
		expect(parsePadding(null, current)).toEqual(current);
	});

	it('refuses padding below 0, past the limit, or not a number', () => {
		for (const bad of [{ padBeforeS: -0.5 }, { padAfterS: 10.5 }, { padBeforeS: 'lots' }]) {
			expect(parsePadding(bad, current)).toEqual({ error: 'Padding is 0 to 10 seconds' });
		}
	});
});

describe('parseReelSpec', () => {
	it('fills in the defaults: 1 s of padding before each clip and 0.5 s after', () => {
		expect(parseReelSpec({})).toEqual(DEFAULT_SPEC);
		expect(DEFAULT_SPEC).toMatchObject({ padBeforeS: 1, padAfterS: 0.5 });
	});

	it('reads a full spec', () => {
		const spec = parseReelSpec({
			filter: { sessionIds: [1, 1], playerIds: [11], actionKeys: ['T'], excludeClipIds: [4] },
			padBeforeS: 0,
			padAfterS: '2.5',
			order: 'shuffle',
			audio: 'none',
			titleS: '1.5',
			musicPath: 'Song.mp3',
			musicGain: 0.8,
			originalGain: 0.5,
			musicStartS: '-12.5'
		});
		expect(spec).toEqual({
			filter: { sessionIds: [1], playerIds: [11], actionKeys: ['t'], excludeClipIds: [4] },
			padBeforeS: 0,
			padAfterS: 2.5,
			order: 'shuffle',
			audio: 'none',
			titleS: 1.5,
			musicPath: 'Song.mp3',
			musicGain: 0.8,
			originalGain: 0.5,
			musicStartS: -12.5
		});
	});

	it('puts the clips’ sound at 35% under a song by default, and keeps both at full with no song', () => {
		expect(parseReelSpec({ musicPath: 'a.m4a' })).toMatchObject({ musicPath: 'a.m4a', musicGain: 1, originalGain: 0.35, musicStartS: 0 });
		expect(parseReelSpec({ musicPath: null, musicGain: 0.2, originalGain: 0.1, musicStartS: 4 })).toMatchObject({ musicPath: null, musicGain: 1, originalGain: 1, musicStartS: 0 });
	});

	it('refuses what it can’t read', () => {
		expect(parseReelSpec({ padBeforeS: -1 })).toEqual({ error: 'Padding is 0 to 10 seconds' });
		expect(parseReelSpec({ padAfterS: 'lots' })).toEqual({ error: 'Padding is 0 to 10 seconds' });
		expect(parseReelSpec({ order: 'random' })).toEqual({ error: 'Order is time, player, shuffle' });
		expect(parseReelSpec({ audio: 'music' })).toEqual({ error: 'Audio is original or none' });
		expect(parseReelSpec({ titleS: 5 })).toEqual({ error: 'The title holds 0, 1.5, 2, 3 seconds' });
		expect(parseReelSpec({ musicPath: '../secret.mp3' })).toEqual({ error: 'Music is a song in the music folder' });
		expect(parseReelSpec({ musicPath: 'notes.txt' })).toEqual({ error: 'Music is a song in the music folder' });
		expect(parseReelSpec({ musicPath: 'a.mp3', musicGain: 1.5 })).toEqual({ error: 'Volume is 0 to 1' });
		expect(parseReelSpec({ musicPath: 'a.mp3', musicStartS: 'soon' })).toEqual({ error: 'The song starts at a number of seconds' });
		expect(parseReelSpec({ filter: { sessionIds: ['1'] } })).toEqual({ error: 'sessionIds must be a list of ids' });
		expect(parseReelSpec({ filter: { actionKeys: ['steal'] } })).toEqual({ error: 'actionKeys must be a list of letters' });
	});
});

describe('formatLength', () => {
	it('reads like a player’s clock', () => {
		expect(formatLength(26.43)).toBe('0:26');
		expect(formatLength(112)).toBe('1:52');
		expect(formatLength(3723)).toBe('1:02:03');
	});
});

describe('copyName', () => {
	it('numbers a copy from 2, past names in use', () => {
		expect(copyName('Highlights', [])).toBe('Highlights 2');
		expect(copyName('Highlights', ['Highlights', 'Highlights 2', 'Highlights 3'])).toBe('Highlights 4');
		expect(copyName('Game 7', ['Game 7'])).toBe('Game 7 2');
	});
});

describe('fillSummary', () => {
	const known = {
		sessions: [
			{ id: 1, name: 'Thursday, July 9, 2026' },
			{ id: 3, name: 'Hoopaholics run' }
		],
		players: [
			{ id: 7, name: 'Liam' },
			{ id: 8, name: 'Ben Smith' },
			{ id: 9, name: 'Dave' },
			{ id: 10, name: 'Dan' }
		],
		actions: [
			{ key: 's', label: 'Score' },
			{ key: 'a', label: 'Assist' }
		]
	};

	it('names the picked session, players, and play types, then the clips', () => {
		expect(fillSummary({ ...ALL_CLIPS, sessionIds: [1], playerIds: [7], actionKeys: ['s'] }, known, 12)).toBe('Thursday, July 9 · Liam · Score · 12 clips');
		expect(fillSummary({ ...ALL_CLIPS, sessionIds: [3], playerIds: [7, 8] }, known, 1)).toBe('Hoopaholics run · Liam & Ben · 1 clip');
	});

	it('counts many players, and says All clips with nothing picked', () => {
		expect(fillSummary({ ...ALL_CLIPS, playerIds: [7, 8, 9, 10] }, known, 30)).toBe('4 players · 30 clips');
		expect(fillSummary(ALL_CLIPS, known, 0)).toBe('All clips · 0 clips');
	});
});

describe('offlineFiles', () => {
	const clips = new Map([
		[1, { fileName: 'GX010097.mp4', offline: true }],
		[2, { fileName: 'GX010098.mp4', offline: true }],
		[3, { fileName: 'GX010099.mp4', offline: false }],
		[4, { fileName: 'GX010097.mp4', offline: true }]
	]);

	it('lists each offline file once, in line order, and says how many', () => {
		const files = offlineFiles([{ clipId: 2 }, { clipId: 3 }, { clipId: 1 }, { clipId: 4 }], clips);
		expect(files).toEqual(['GX010098.mp4', 'GX010097.mp4']);
		expect(offlineNote(files)).toBe('2 files are not on this disk: GX010098.mp4, GX010097.mp4. Put them back anywhere under raw/ to render.');
		expect(offlineNote(['GX010097.mp4'])).toBe('1 file is not on this disk: GX010097.mp4. Put it back anywhere under raw/ to render.');
	});

	it('lists nothing when every line’s file is on this disk, or its clip is gone', () => {
		expect(offlineFiles([{ clipId: 3 }, { clipId: 99 }], clips)).toEqual([]);
	});
});
