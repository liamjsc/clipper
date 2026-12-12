import { describe, expect, it } from 'vitest';
import fixture from './fixtures/probe-gx010042.json';
import { parseProbe, parseRate } from './probe.ts';

describe('parseProbe', () => {
	it('reads the generated GoPro chapter', () => {
		expect(parseProbe(fixture)).toEqual({
			durationS: 75,
			fps: 60,
			width: 1920,
			height: 1080,
			codec: 'h264',
			sizeBytes: 129874585,
			recordedAt: '2026-12-06T18:00:00.000Z'
		});
	});

	it('leaves recordedAt empty when the container has no creation time', () => {
		const bare = structuredClone(fixture) as { format: { tags?: unknown }; streams: { tags?: unknown }[] };
		delete bare.format.tags;
		for (const s of bare.streams) delete s.tags;
		expect(parseProbe(bare).recordedAt).toBeNull();
	});

	it('rejects a file with no video stream', () => {
		expect(() => parseProbe({ streams: [{ codec_type: 'audio' }], format: {} })).toThrow('no video stream');
	});
});

describe('parseRate', () => {
	it('handles NTSC rates and junk', () => {
		expect(parseRate('60000/1001')).toBeCloseTo(59.94, 2);
		expect(parseRate('0/0')).toBeNull();
		expect(parseRate(undefined)).toBeNull();
	});
});

describe('parseProbe on a real GoPro HEVC file', () => {
	it('picks the video stream past the tmcd and gpmd data streams', async () => {
		const real = (await import('./fixtures/probe-gx010092-real.json')).default;
		expect(parseProbe(real)).toEqual({
			durationS: 1317.783133,
			fps: 30000 / 1001,
			width: 1920,
			height: 1080,
			codec: 'hevc',
			sizeBytes: 399163564,
			recordedAt: '2026-07-10T03:53:41.000Z'
		});
	});

	it('skips cover art', () => {
		const withArt = {
			streams: [
				{ codec_type: 'video', codec_name: 'mjpeg', width: 320, height: 240, avg_frame_rate: '0/0', r_frame_rate: '90000/1', disposition: { attached_pic: 1 } },
				...fixture.streams
			],
			format: fixture.format
		};
		expect(parseProbe(withArt).codec).toBe('h264');
	});
});
