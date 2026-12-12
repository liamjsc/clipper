import { describe, expect, it } from 'vitest';
import { exportArgs, progressSeconds, proxyArgs, spriteArgs, spriteIndex } from './ffmpeg.ts';

const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

describe('spriteIndex', () => {
	it('has one tile per started second at 160 px wide', () => {
		expect(spriteIndex(75, 1920, 1080)).toEqual({ count: 75, columns: 10, tileWidth: 160, tileHeight: 90, intervalS: 1 });
		expect(spriteIndex(1317.783133, 1920, 1080).count).toBe(1318);
		expect(spriteIndex(10, 1080, 1920).tileHeight).toBe(284);
	});
});

describe('proxyArgs', () => {
	const args = proxyArgs({ input: '/r/GX010092.MP4', output: '/p/1.part.mp4', encoder: 'libx264' });

	it('keeps only the first video and audio stream', () => {
		expect(args.filter((a, i) => args[i - 1] === '-map')).toEqual(['0:v:0', '0:a:0?']);
		expect(after(args, '-write_tmcd')).toBe('0');
	});

	it('writes a 720p proxy with a keyframe every 15 frames and no B-frames', () => {
		expect(after(args, '-vf')).toContain("scale=-2:'min(720,ih)'");
		expect(after(args, '-g')).toBe('15');
		expect(after(args, '-bf')).toBe('0');
		expect(after(args, '-sc_threshold')).toBe('0');
		expect(after(args, '-crf')).toBe('23');
		expect(after(args, '-preset')).toBe('veryfast');
		expect(after(args, '-b:a')).toBe('96k');
		expect(args.at(-1)).toBe('/p/1.part.mp4');
	});

	it('reports progress on stdout', () => {
		expect(after(args, '-progress')).toBe('pipe:1');
	});

	it('uses quality mode on VideoToolbox', () => {
		const vt = proxyArgs({ input: '/r/a.mp4', output: '/p/a.mp4', encoder: 'h264_videotoolbox' });
		expect(after(vt, '-c:v')).toBe('h264_videotoolbox');
		expect(vt).not.toContain('-crf');
	});
});

describe('spriteArgs', () => {
	const args = spriteArgs({ proxy: '/p/1.mp4', output: '/t/1.part.jpg', index: spriteIndex(1317.78, 1920, 1080) });

	it('decodes only keyframes and tiles 160 px thumbnails in rows of 10', () => {
		expect(after(args, '-skip_frame')).toBe('nokey');
		expect(after(args, '-vf')).toContain('scale=160:90,tile=10x132');
		expect(after(args, '-frames:v')).toBe('1');
		expect(args.at(-1)).toBe('/t/1.part.jpg');
	});
});

describe('exportArgs', () => {
	const base = { input: '/r/a.mp4', output: '/c/a.mp4', inS: 10.5, outS: 14.25, fps: 60 };

	it('copy mode seeks the input and copies streams', () => {
		const args = exportArgs({ ...base, mode: 'copy', encoder: 'libx264' });
		expect(after(args, '-ss')).toBe('10.500000');
		expect(after(args, '-to')).toBe('14.250000');
		expect(args.indexOf('-ss')).toBeLessThan(args.indexOf('-i'));
		expect(after(args, '-c')).toBe('copy');
		expect(after(args, '-avoid_negative_ts')).toBe('make_zero');
		expect(args.filter((a, i) => args[i - 1] === '-map')).toEqual(['0:v:0', '0:a:0?']);
		expect(after(args, '-write_tmcd')).toBe('0');
	});

	it('encode mode seeks to the in frame and keeps out minus in frames', () => {
		const args = exportArgs({ ...base, inS: 29.983, outS: 34, mode: 'encode', encoder: 'libx264' });
		expect(after(args, '-ss')).toBe('29.983333');
		expect(after(args, '-t')).toBe('4.016667');
		expect(after(args, '-c:v')).toBe('libx264');
		expect(after(args, '-crf')).toBe('18');
		expect(after(args, '-c:a')).toBe('copy');
	});

	it('encode mode never seeks past the in frame at NTSC rates', () => {
		const fps = 30000 / 1001;
		for (let frame = 0; frame < 40000; frame += 37) {
			const args = exportArgs({ ...base, inS: Math.round((frame / fps) * 1000) / 1000, outS: 9999, fps, mode: 'encode', encoder: 'libx264' });
			expect(Number(after(args, '-ss'))).toBeLessThanOrEqual(frame / fps);
			expect(frame / fps - Number(after(args, '-ss'))).toBeLessThan(1e-6);
		}
	});

	it('never seeks before zero', () => {
		const args = exportArgs({ ...base, inS: 0, mode: 'encode', encoder: 'libx264' });
		expect(after(args, '-ss')).toBe('0.000000');
	});
});

describe('progressSeconds', () => {
	it('takes the last out_time_us in a chunk', () => {
		const chunk = 'frame=10\nout_time_us=1500000\nprogress=continue\nframe=20\nout_time_us=3250000\nprogress=continue\n';
		expect(progressSeconds(chunk)).toBe(3.25);
		expect(progressSeconds('frame=1\n')).toBeNull();
	});
});
