import { describe, expect, it } from 'vitest';
import { clipFacts } from './facts.ts';
import { clipSpans, count, spreadMoments, tallyLine } from './library.ts';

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
