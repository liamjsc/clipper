import { describe, expect, it } from 'vitest';
import {
	concatList,
	exportArgs,
	progressSeconds,
	proxyArgs,
	reelClipArgs,
	reelConcatArgs,
	reelTitleArgs,
	spriteArgs,
	spriteIndex,
	titleLayout,
	titleLines
} from './ffmpeg.ts';

const HD = { width: 1920, height: 1080 };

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

describe('reelClipArgs', () => {
	const base = { input: '/r/GX010092.MP4', output: '/t/001.mov', inS: 262.095, outS: 270.036, fps: 30000 / 1001, crop: null, source: HD, encoder: 'libx264' as const };

	it('seeks to the in frame and writes whole 30 fps frames with audio of the same length', () => {
		const args = reelClipArgs({ ...base, audio: 'source' });
		expect(after(args, '-ss')).toBe('262.095166');
		expect(args.indexOf('-ss')).toBeLessThan(args.indexOf('-i'));
		expect(after(args, '-frames:v')).toBe('238');
		expect(after(args, '-t')).toBe('7.933333');
		expect(args.filter((a, i) => args[i - 1] === '-map')).toEqual(['0:v:0', '0:a:0']);
		expect(after(args, '-c:a')).toBe('pcm_s16le');
		expect(after(args, '-ar')).toBe('48000');
		expect(after(args, '-vf')).toMatch(/^fps=30,scale=1920:1080:force_original_aspect_ratio=decrease:out_range=tv,pad=1920:1080:\(ow-iw\)\/2:\(oh-ih\)\/2,setsar=1,format=yuv420p$/);
		expect(after(args, '-crf')).toBe('18');
		expect(after(args, '-preset')).toBe('fast');
		expect(after(args, '-color_range')).toBe('tv');
		expect(after(args, '-f')).toBe('mov');
	});

	it('fills a source with no audio with silence, and leaves audio out when asked', () => {
		const silent = reelClipArgs({ ...base, audio: 'silence' });
		expect(silent).toContain('anullsrc=r=48000:cl=stereo');
		expect(silent.filter((a, i) => silent[i - 1] === '-map')).toEqual(['0:v:0', '1:a:0']);
		const none = reelClipArgs({ ...base, audio: 'none' });
		expect(none).toContain('-an');
		expect(none).not.toContain('-c:a');
	});

	it('cuts a cropped line’s rect out of the source at 30 fps, then scales it to 1080p', () => {
		const hold = reelClipArgs({ ...base, crop: { start: { x: 0.5, y: 0, w: 0.5, h: 0.5 }, end: null }, audio: 'source' });
		expect(after(hold, '-vf')).toBe('fps=30,crop=960:540:960:0,scale=1920:1080:out_range=tv,setsar=1,format=yuv420p');
		const move = reelClipArgs({ ...base, crop: { start: { x: 0, y: 0, w: 1, h: 1 }, end: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 } }, audio: 'source' });
		expect(after(move, '-vf')).toMatch(/^fps=30,perspective=x0=W\*\(0\+0\.25\*\(on-1\)\/238\):.*,setsar=1,format=yuv420p$/);
	});
});

describe('titleLines', () => {
	it('keeps a short name on one line at up to 120 px', () => {
		expect(titleLines('Thursday run highlights')).toEqual({ lines: ['Thursday run highlights'], fontSize: 115 });
		expect(titleLines('Andrew')).toEqual({ lines: ['Andrew'], fontSize: 120 });
	});

	it('splits a long name into two balanced lines, dropping the dot at the break', () => {
		expect(titleLines('Andrew highlights · Thursday, July 9, 2026')).toEqual({ lines: ['Andrew highlights', 'Thursday, July 9, 2026'], fontSize: 120 });
		const long = titleLines('Andrew, Ben & Dan · Steals, Blocks & Rebounds · Thursday, July 9, 2026');
		expect(long.lines).toHaveLength(2);
		expect(Math.max(...long.lines.map((l) => l.length)) * 0.6 * long.fontSize).toBeLessThanOrEqual(1600);
	});
});

describe('titleLayout', () => {
	it('centers the lines on the frame and gives each baseline', () => {
		expect(titleLayout('Andrew')).toEqual({ fontSize: 120, lines: [{ text: 'Andrew', baseline: 582 }] });
		expect(titleLayout('Andrew highlights · Thursday, July 9, 2026').lines.map((l) => l.baseline)).toEqual([510, 654]);
	});
});

describe('reelTitleArgs', () => {
	const base = { input: '/r/GX010092.MP4', output: '/t/title.mov', inS: 262.095, fps: 30000 / 1001, crop: null, source: HD, name: "Liam's: run, [best]", encoder: 'libx264' as const, font: '/f/Arial Bold.ttf' };

	it('holds the first clip’s first frame for the title’s length with silence under it', () => {
		const args = reelTitleArgs({ ...base, titleS: 2, audio: true });
		expect(after(args, '-ss')).toBe('262.095166');
		expect(after(args, '-frames:v')).toBe('60');
		expect(after(args, '-t')).toBe('2.000000');
		expect(args).toContain('anullsrc=r=48000:cl=stereo');
		expect(args.filter((a, i) => args[i - 1] === '-map')).toEqual(['[v]', '1:a:0']);
		expect(after(args, '-c:a')).toBe('pcm_s16le');
		expect(after(args, '-color_range')).toBe('tv');
	});

	it('fades in, then fades the dark card and the name out over the last half second', () => {
		const graph = after(reelTitleArgs({ ...base, titleS: 1.5, audio: false }), '-filter_complex');
		expect(graph).toContain('trim=end_frame=1,loop=loop=-1:size=1');
		expect(graph).toContain('fade=t=out:st=1.000:d=0.5:alpha=1');
		expect(graph).toContain('fade=t=in:st=0:d=0.4');
	});

	it('escapes the name and the font path for the filtergraph', () => {
		const graph = after(reelTitleArgs({ ...base, titleS: 2, audio: false }), '-filter_complex');
		expect(graph).toContain("text=Liam\\\\\\'s\\\\: run\\, \\[best\\]");
		expect(graph).toContain('fontfile=/f/Arial Bold.ttf');
		expect(graph).toContain('expansion=none');
	});

	it('darkens by scaling luma and chroma alike, which keeps the colour', () => {
		const graph = after(reelTitleArgs({ ...base, titleS: 2, audio: false }), '-filter_complex');
		expect(graph).toContain('[fg]lutyuv=y=16+(val-16)*0.38:u=128+(val-128)*0.38:v=128+(val-128)*0.38,drawtext=');
		expect(graph).not.toContain('drawbox');
	});

	it('frames the title as clip 1 starts: its crop’s start rect, held', () => {
		const crop = { start: { x: 0.5, y: 0, w: 0.5, h: 0.5 }, end: { x: 0, y: 0, w: 1, h: 1 } };
		const graph = after(reelTitleArgs({ ...base, crop, titleS: 2, audio: false }), '-filter_complex');
		expect(graph).toContain('setpts=N/30/TB,fps=30,crop=960:540:960:0,scale=1920:1080:out_range=tv,setsar=1,format=yuv420p,split[bg][fg]');
	});

	it('leaves audio out when the reel has none', () => {
		const args = reelTitleArgs({ ...base, titleS: 2, audio: false });
		expect(args).toContain('-an');
		expect(args).not.toContain('anullsrc=r=48000:cl=stereo');
	});
});

describe('reelConcatArgs', () => {
	it('copies video and encodes the audio once', () => {
		const args = reelConcatArgs({ list: '/t/list.txt', output: '/l/reels/a.part.mp4', audio: true, music: null });
		expect(after(args, '-f')).toBe('concat');
		expect(after(args, '-c:v')).toBe('copy');
		expect(after(args, '-c:a')).toBe('aac');
		expect(after(args, '-b:a')).toBe('160k');
		expect(after(args, '-movflags')).toBe('+faststart');
		expect(after(args, '-map')).toBe('0:v:0');
		expect(args).toContain('0:a:0');
		expect(reelConcatArgs({ list: '/t/list.txt', output: '/o.mp4', audio: false, music: null })).not.toContain('-c:a');
	});

	const music = { path: '/l/music/song.mp3', gain: 0.8, originalGain: 0.35, startS: 0, durationS: 25.933333 };

	it('loops the song from the reel’s start, cuts it to the reel, fades its last 2 s, and mixes it after the join', () => {
		const args = reelConcatArgs({ list: '/t/list.txt', output: '/o.mp4', audio: true, music });
		expect(args.indexOf('-stream_loop')).toBe(args.indexOf('/l/music/song.mp3') - 3);
		expect(after(args, '-stream_loop')).toBe('-1');
		expect(after(args, '-filter_complex')).toBe(
			'[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=N/SR/TB,atrim=duration=25.933333,afade=t=out:st=23.933333:d=2.000000[m];' +
				'[0:a][m]amerge=inputs=2,pan=stereo|c0=0.35*c0+0.8*c2|c1=0.35*c1+0.8*c3[a]'
		);
		expect(args.filter((a, i) => args[i - 1] === '-map')).toEqual(['0:v:0', '[a]']);
		expect(after(args, '-c:v')).toBe('copy');
		expect(after(args, '-c:a')).toBe('aac');
	});

	it('plays the song alone when the reel has no sound of its own, and fades a short reel over its whole length', () => {
		const args = reelConcatArgs({ list: '/t/list.txt', output: '/o.mp4', audio: false, music: { ...music, durationS: 1.5 } });
		expect(after(args, '-filter_complex')).toBe(
			'[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=N/SR/TB,atrim=duration=1.500000,afade=t=out:st=0.000000:d=1.500000,volume=0.8[a]'
		);
		expect(after(args, '-c:a')).toBe('aac');
	});

	it('delays a song that starts late and skips into one that began before the reel, before the cut and the fade', () => {
		const graph = (startS: number) => after(reelConcatArgs({ list: '/t/list.txt', output: '/o.mp4', audio: true, music: { ...music, startS } }), '-filter_complex');
		expect(graph(3)).toBe(
			'[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=N/SR/TB,adelay=144000S:all=1,atrim=duration=25.933333,afade=t=out:st=23.933333:d=2.000000[m];' +
				'[0:a][m]amerge=inputs=2,pan=stereo|c0=0.35*c0+0.8*c2|c1=0.35*c1+0.8*c3[a]'
		);
		expect(graph(-5)).toBe(
			'[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=N/SR/TB,atrim=start_sample=240000,asetpts=N/SR/TB,atrim=duration=25.933333,afade=t=out:st=23.933333:d=2.000000[m];' +
				'[0:a][m]amerge=inputs=2,pan=stereo|c0=0.35*c0+0.8*c2|c1=0.35*c1+0.8*c3[a]'
		);
	});

	it('quotes each part path for the list', () => {
		expect(concatList(['/t/000.mov', "/t/it's.mov"])).toBe("file '/t/000.mov'\nfile '/t/it'\\''s.mov'\n");
	});
});
