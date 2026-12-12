import { describe, expect, it } from 'vitest';
import {
	concatList,
	exportArgs,
	filterValue,
	progressSeconds,
	proxyArgs,
	reelClipArgs,
	reelConcatArgs,
	reelTitleArgs,
	spriteArgs,
	spriteIndex,
	titleFontSize
} from './ffmpeg.ts';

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

describe('filterValue', () => {
	it('escapes for the option and then for the filtergraph, as ffmpeg-filters shows', () => {
		expect(filterValue("this is a 'string': may contain one, or more, special characters")).toBe(
			"this is a \\\\\\'string\\\\\\'\\\\: may contain one\\, or more\\, special characters"
		);
		expect(filterValue('Andrew Steal 2')).toBe('Andrew Steal 2');
		expect(filterValue('[a];b')).toBe('\\[a\\]\\;b');
	});
});

describe('reelClipArgs', () => {
	const base = { input: '/r/GX010092.MP4', output: '/t/001.mov', inS: 262.095, outS: 270.036, fps: 30000 / 1001, encoder: 'libx264' as const, font: '/f/Arial Bold.ttf' };

	it('seeks to the in frame and writes whole 30 fps frames with audio of the same length', () => {
		const args = reelClipArgs({ ...base, caption: null, audio: 'source' });
		expect(after(args, '-ss')).toBe('262.095166');
		expect(args.indexOf('-ss')).toBeLessThan(args.indexOf('-i'));
		expect(after(args, '-frames:v')).toBe('238');
		expect(after(args, '-t')).toBe('7.933333');
		expect(args.filter((a, i) => args[i - 1] === '-map')).toEqual(['0:v:0', '0:a:0']);
		expect(after(args, '-c:a')).toBe('pcm_s16le');
		expect(after(args, '-ar')).toBe('48000');
		expect(after(args, '-vf')).toMatch(/^fps=30,scale=1920:1080:force_original_aspect_ratio=decrease:out_range=tv,pad=1920:1080/);
		expect(after(args, '-crf')).toBe('18');
		expect(after(args, '-preset')).toBe('fast');
		expect(after(args, '-color_range')).toBe('tv');
		expect(after(args, '-f')).toBe('mov');
	});

	it('burns the caption in the lower left for its first two seconds', () => {
		const vf = after(reelClipArgs({ ...base, caption: "Dan's Score 1", audio: 'source' }), '-vf');
		expect(vf).toContain("drawtext=fontfile=/f/Arial Bold.ttf:expansion=none:text=Dan\\\\\\'s Score 1:");
		expect(vf).toContain('x=64:y=h-th-72');
		expect(vf).toContain('enable=lt(t\\,2)');
	});

	it('fills a source with no audio with silence, and leaves audio out when asked', () => {
		const silent = reelClipArgs({ ...base, caption: null, audio: 'silence' });
		expect(silent).toContain('anullsrc=r=48000:cl=stereo');
		expect(silent.filter((a, i) => silent[i - 1] === '-map')).toEqual(['0:v:0', '1:a:0']);
		const none = reelClipArgs({ ...base, caption: null, audio: 'none' });
		expect(none).toContain('-an');
		expect(none).not.toContain('-c:a');
	});
});

describe('reelTitleArgs', () => {
	it('draws the name and dates on a dark 2.5 s card with silent audio', () => {
		const args = reelTitleArgs({ name: 'Thursday run highlights', dates: 'Thursday, July 9, 2026', output: '/t/000.mov', audio: true, encoder: 'h264_videotoolbox', font: '/f/a.ttf' });
		expect(args).toContain('color=c=0x0b0c0e:s=1920x1080:r=30');
		expect(after(args, '-frames:v')).toBe('75');
		expect(after(args, '-t')).toBe('2.500000');
		expect(after(args, '-vf')).toContain('text=Thursday run highlights:fontsize=96');
		expect(after(args, '-vf')).toContain('text=Thursday\\, July 9\\, 2026:fontsize=40');
		expect(after(args, '-c:v')).toBe('h264_videotoolbox');
	});

	it('shrinks a long name to fit', () => {
		expect(titleFontSize('Andrew highlights')).toBe(96);
		expect(titleFontSize('Andrew, Ben & Dan highlights · Friday afternoon run')).toBe(54);
	});
});

describe('reelConcatArgs', () => {
	it('copies video and encodes the audio once', () => {
		const args = reelConcatArgs({ list: '/t/list.txt', output: '/l/reels/a.part.mp4', audio: true });
		expect(after(args, '-f')).toBe('concat');
		expect(after(args, '-c:v')).toBe('copy');
		expect(after(args, '-c:a')).toBe('aac');
		expect(after(args, '-b:a')).toBe('160k');
		expect(after(args, '-movflags')).toBe('+faststart');
		expect(reelConcatArgs({ list: '/t/list.txt', output: '/o.mp4', audio: false })).not.toContain('-c:a');
	});

	it('quotes each part path for the list', () => {
		expect(concatList(['/t/000.mov', "/t/it's.mov"])).toBe("file '/t/000.mov'\nfile '/t/it'\\''s.mov'\n");
	});
});
