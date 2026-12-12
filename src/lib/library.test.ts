import { describe, expect, it } from 'vitest';
import { clipFacts } from './facts.ts';
import { clipSpans, count, matchClips, NO_FILTER, spreadMoments, tallyLine } from './library.ts';

const tag = (clipId: number, playerId: number, playerName: string) => ({ id: clipId * 10 + playerId, clipId, actionId: 1, actionLabel: 'Score', playerId, playerName });

describe('count', () => {
	it('says one or many', () => {
		expect(count(1, 'clip')).toBe('1 clip');
		expect(count(0, 'clip')).toBe('0 clips');
	});
});

describe('tallyLine', () => {
	it('lists first names by tag count, then the untagged clips', () => {
		const facts = clipFacts([
			{ inS: 0, outS: 1, tags: [tag(1, 10, 'dan thompson'), tag(1, 11, 'Andrew Haviland')] },
			{ inS: 0, outS: 1, tags: [tag(2, 11, 'Andrew Haviland')] },
			{ inS: 0, outS: 1, tags: [] },
			{ inS: 0, outS: 1, tags: [] }
		]);
		expect(tallyLine(facts)).toBe('Andrew 2 · Dan 1 · 2 untagged');
		expect(tallyLine(facts, 1)).toBe('Andrew 2 · +1 · 2 untagged');
		expect(tallyLine(clipFacts([]))).toBe('');
	});
});

describe('spreadMoments', () => {
	const videos = [
		{ id: 5, durationS: 600 },
		{ id: 6, durationS: 200 }
	];

	it('spreads moments over the videos end to end', () => {
		expect(spreadMoments(videos, 4).map((m) => [m.video.id, m.seconds])).toEqual([
			[5, 100],
			[5, 300],
			[5, 500],
			[6, 100]
		]);
	});

	it('has nothing to show without videos', () => {
		expect(spreadMoments([], 4)).toEqual([]);
	});
});

describe('clipSpans', () => {
	it('places clips as fractions of the video', () => {
		expect(clipSpans({ durationS: 100 }, [{ id: 1, inS: 25, outS: 30, tags: [] }])).toEqual([{ id: 1, left: 0.25, width: 0.05, tagged: false }]);
	});
});

describe('matchClips', () => {
	const clips = [
		{ id: 1, tags: [{ playerId: 10, actionId: 1 }] },
		{ id: 2, tags: [{ playerId: 11, actionId: 4 }, { playerId: 10, actionId: 2 }] },
		{ id: 3, tags: [{ playerId: null, actionId: 1 }] },
		{ id: 4, tags: [] }
	];
	const ids = (f: Parameters<typeof matchClips>[1]) => matchClips(clips, f).map((c) => c.id);

	it('keeps every clip with no filter', () => {
		expect(ids(NO_FILTER)).toEqual([1, 2, 3, 4]);
	});

	it('keeps clips with a tag for any chosen player', () => {
		expect(ids({ ...NO_FILTER, players: new Set([10]) })).toEqual([1, 2]);
		expect(ids({ ...NO_FILTER, players: new Set([10, 11]) })).toEqual([1, 2]);
	});

	it('needs the chosen player and action on the same tag', () => {
		expect(ids({ ...NO_FILTER, players: new Set([10]), actions: new Set([1]) })).toEqual([1]);
		expect(ids({ ...NO_FILTER, players: new Set([11]), actions: new Set([2]) })).toEqual([]);
		expect(ids({ ...NO_FILTER, actions: new Set([1]) })).toEqual([1, 3]);
	});

	it('keeps only untagged clips when asked', () => {
		expect(ids({ ...NO_FILTER, untagged: true })).toEqual([4]);
	});
});
