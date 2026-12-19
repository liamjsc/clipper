import { describe, expect, it } from 'vitest';
import { clipFacts, groupSessions, playable, sumFacts, videoState, type FactTag } from './facts.ts';

const tag = (id: number, clipId: number, action: [number, string], player: [number, string] | null = null): FactTag => ({
	id,
	clipId,
	actionId: action[0],
	actionLabel: action[1],
	playerId: player?.[0] ?? null,
	playerName: player?.[1] ?? null
});
const SCORE: [number, string] = [1, 'Score'];
const STEAL: [number, string] = [4, 'Steal'];
const DAN: [number, string] = [10, 'dan thompson'];
const ANDREW: [number, string] = [11, 'Andrew Haviland'];

const at = (min: number) => new Date(Date.UTC(2026, 11, 11, 21, min)).toISOString();
const source = (id: number, sessionId: number, min: number) => ({
	id,
	sessionId,
	chapterGroup: String(id),
	chapterIndex: 1,
	recordedAt: at(min),
	durationS: 600,
	missing: null,
	proxyStatus: 'ready' as const
});

describe('clipFacts', () => {
	it('counts clips, untagged clips, marked seconds, and tags per player and action', () => {
		const f = clipFacts([
			{ inS: 10, outS: 16.2, tags: [tag(1, 1, SCORE, DAN)] },
			{ inS: 40, outS: 44.1, tags: [tag(2, 2, STEAL, ANDREW), tag(3, 2, SCORE, ANDREW)] },
			{ inS: 50, outS: 55.5, tags: [tag(4, 3, SCORE)] },
			{ inS: 60, outS: 63, tags: [] }
		]);
		expect(f.clips).toBe(4);
		expect(f.untagged).toBe(1);
		expect(f.markedS).toBe(18.8);
		expect(f.players).toEqual([
			{ id: 11, label: 'Andrew Haviland', count: 2 },
			{ id: 10, label: 'dan thompson', count: 1 }
		]);
		expect(f.actions).toEqual([
			{ id: 1, label: 'Score', count: 3 },
			{ id: 4, label: 'Steal', count: 1 }
		]);
	});

	it('is all zeros with no clips', () => {
		expect(clipFacts([])).toEqual({ clips: 0, untagged: 0, markedS: 0, players: [], actions: [] });
	});
});

describe('sumFacts', () => {
	it('adds facts the same as counting all the clips at once', () => {
		const a = [{ inS: 0, outS: 5, tags: [tag(1, 1, SCORE, DAN)] }];
		const b = [
			{ inS: 0, outS: 3, tags: [tag(2, 2, SCORE, DAN), tag(3, 2, STEAL, ANDREW)] },
			{ inS: 9, outS: 12, tags: [] }
		];
		expect(sumFacts([clipFacts(a), clipFacts(b)])).toEqual(clipFacts([...a, ...b]));
	});
});

describe('videoState', () => {
	it('puts a missing file before its proxy status, offline when it is gone and missing when it was removed', () => {
		expect(videoState({ missing: 'gone', proxyStatus: 'ready' })).toBe('offline');
		expect(videoState({ missing: 'removed', proxyStatus: 'ready' })).toBe('missing');
		expect(videoState({ missing: null, proxyStatus: 'pending' })).toBe('queued');
		expect(videoState({ missing: null, proxyStatus: 'running' })).toBe('encoding');
	});
});

describe('playable', () => {
	it('plays a video with a ready proxy whose file is on this disk or offline, not one removed from Footage', () => {
		expect(playable({ missing: null, proxyStatus: 'ready' })).toBe(true);
		expect(playable({ missing: 'gone', proxyStatus: 'ready' })).toBe(true);
		expect(playable({ missing: 'gone', proxyStatus: 'pending' })).toBe(false);
		expect(playable({ missing: 'removed', proxyStatus: 'ready' })).toBe(false);
		expect(playable({ missing: null, proxyStatus: 'running' })).toBe(false);
	});
});

describe('groupSessions', () => {
	const ZOOMED = { start: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, end: null };
	const sessions = [
		{ id: 1, date: '2026-07-09' },
		{ id: 3, date: '2026-12-11' }
	];
	const sources = [source(6, 3, 56), source(5, 3, 28), source(1, 1, 0)];
	const clips = [
		{ id: 9, sessionId: 3, sourceId: 5, inS: 400, outS: 404, crop: null },
		{ id: 15, sessionId: 3, sourceId: 6, inS: 345, outS: 350, crop: ZOOMED },
		{ id: 8, sessionId: 3, sourceId: 5, inS: 153, outS: 159, crop: null },
		{ id: 16, sessionId: 3, sourceId: 6, inS: 415, outS: 421, crop: null }
	];
	const tags = [tag(17, 15, SCORE, ANDREW), tag(9, 8, SCORE, DAN), tag(15, 9, STEAL, ANDREW)];
	const [friday, thursday] = groupSessions(sessions, sources, clips, tags);

	it('lists sessions newest first with their videos in recording order', () => {
		expect([friday.id, thursday.id]).toEqual([3, 1]);
		expect(friday.videos.map((v) => v.id)).toEqual([5, 6]);
		expect(friday.durationS).toBe(1200);
		expect(friday.states.ready).toBe(2);
	});

	it('numbers clips within their video and names them by player and action', () => {
		expect(friday.videos[0].clips.map((c) => [c.n, c.name, c.title, c.chips])).toEqual([
			[1, 'Dan · Score', 'Dan', ['Score · Dan']],
			[2, 'Andrew · Steal', 'Andrew', ['Steal · Andrew']]
		]);
		expect(friday.videos[1].clips.map((c) => [c.n, c.name, c.title, c.chips])).toEqual([
			[1, 'Andrew · Score', 'Andrew', ['Score · Andrew']],
			[2, 'Clip 2', 'Clip 2', []]
		]);
	});

	it('keeps each clip’s framing', () => {
		expect(friday.videos.flatMap((v) => v.clips.map((c) => [c.id, c.crop]))).toEqual([
			[8, null],
			[9, null],
			[15, ZOOMED],
			[16, null]
		]);
	});

	it('gives each video its facts and sums them for the session', () => {
		expect(friday.videos.map((v) => [v.facts.clips, v.facts.untagged])).toEqual([
			[2, 0],
			[2, 1]
		]);
		expect(friday.facts.clips).toBe(4);
		expect(friday.facts.untagged).toBe(1);
		expect(friday.facts.players).toEqual([
			{ id: 11, label: 'Andrew Haviland', count: 2 },
			{ id: 10, label: 'dan thompson', count: 1 }
		]);
		expect(thursday.facts.clips).toBe(0);
	});
});
