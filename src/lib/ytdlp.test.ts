import { describe, expect, it } from 'vitest';
import { checksumFor, NO_NETWORK, NOT_A_VIDEO, parseRelease, parseVideoUrl, PLAYLIST, readLine, songFailure, songStatus, ytdlpArgs } from './ytdlp.ts';

const watch = (id: string) => ({ ok: true, id, url: `https://www.youtube.com/watch?v=${id}` });

describe('parseVideoUrl', () => {
	it('takes watch, youtu.be, and shorts links as the plain watch URL', () => {
		expect(parseVideoUrl('https://www.youtube.com/watch?v=wz1-ZMysDVY')).toEqual(watch('wz1-ZMysDVY'));
		expect(parseVideoUrl('  https://youtu.be/wz1-ZMysDVY?si=Ab12_xyz&t=30 ')).toEqual(watch('wz1-ZMysDVY'));
		expect(parseVideoUrl('https://youtube.com/shorts/abcdefghijk?feature=share')).toEqual(watch('abcdefghijk'));
		expect(parseVideoUrl('https://m.youtube.com/watch?v=abcdefghijk&t=1s')).toEqual(watch('abcdefghijk'));
		expect(parseVideoUrl('https://music.youtube.com/watch?v=abcdefghijk')).toEqual(watch('abcdefghijk'));
	});

	it('takes a link pasted without its scheme', () => {
		expect(parseVideoUrl('youtube.com/watch?v=abcdefghijk')).toEqual(watch('abcdefghijk'));
		expect(parseVideoUrl('youtu.be/abcdefghijk')).toEqual(watch('abcdefghijk'));
	});

	it('takes a video opened from a playlist as the video alone', () => {
		expect(parseVideoUrl('https://www.youtube.com/watch?v=abcdefghijk&list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG&index=3')).toEqual(watch('abcdefghijk'));
	});

	it('refuses a playlist', () => {
		expect(parseVideoUrl('https://www.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG')).toEqual({ ok: false, error: PLAYLIST });
		expect(parseVideoUrl('https://www.youtube.com/watch?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG')).toEqual({ ok: false, error: PLAYLIST });
	});

	it('refuses other sites, channels, broken ids, and text', () => {
		for (const text of [
			'https://vimeo.com/76979871',
			'https://www.youtube.com/@creativecommonsmusic',
			'https://www.youtube.com/watch?v=short',
			'https://youtu.be/',
			'https://notyoutube.com/watch?v=abcdefghijk',
			'https://www.youtube.com.evil.example/watch?v=abcdefghijk',
			'-o /etc/passwd',
			'not a link',
			''
		])
			expect(parseVideoUrl(text), text).toEqual({ ok: false, error: NOT_A_VIDEO });
	});
});

describe('ytdlpArgs', () => {
	const o = { url: 'https://www.youtube.com/watch?v=abcdefghijk', music: '/lib/music', temp: '/lib/music/.youtube-1', cache: '/lib/tools/cache', ffmpeg: null, node: '/usr/local/bin/node' };

	it('ends with the URL after --, so nothing in it reads as an option', () => {
		expect(ytdlpArgs(o).slice(-2)).toEqual(['--', o.url]);
	});

	it('downloads into the temp folder and moves the m4a into the music folder, never over a file', () => {
		const args = ytdlpArgs(o).join(' ');
		expect(args).toContain('-P home:/lib/music -P temp:/lib/music/.youtube-1');
		expect(args).toContain('-x --audio-format m4a');
		expect(args).toContain('--no-overwrites');
		expect(args).toContain('--no-playlist');
		expect(args).toContain('--ignore-config');
		expect(args).toContain('--js-runtimes node:/usr/local/bin/node');
	});

	it('names ffmpeg only when clipper has a path for it', () => {
		expect(ytdlpArgs(o)).not.toContain('--ffmpeg-location');
		const args = ytdlpArgs({ ...o, ffmpeg: '/Applications/clipper.app/Contents/MacOS/ffmpeg' });
		expect(args[args.indexOf('--ffmpeg-location') + 1]).toBe('/Applications/clipper.app/Contents/MacOS/ffmpeg');
	});
});

describe('readLine', () => {
	it('reads the lines yt-dlp prints for clipper', () => {
		expect(readLine('clipper-title Creative Commons Music: At Night CC BY 4.0')).toEqual({ kind: 'title', title: 'Creative Commons Music: At Night CC BY 4.0' });
		expect(readLine('clipper-progress 620966 1241932')).toEqual({ kind: 'progress', fraction: 0.5 });
		expect(readLine('clipper-file /lib/music/At Night.m4a')).toEqual({ kind: 'file', path: '/lib/music/At Night.m4a' });
	});

	it('skips progress with no size and every other line', () => {
		expect(readLine('clipper-progress 1024 NA')).toBeNull();
		expect(readLine('[youtube] Extracting URL: https://www.youtube.com/watch?v=wz1-ZMysDVY')).toBeNull();
	});
});

describe('songFailure', () => {
	const js = 'WARNING: [youtube] No supported JavaScript runtime could be found.\n';

	it('reads a private video, a missing one, and no network plainly', () => {
		expect(songFailure(js + "ERROR: [youtube] abcdefghijk: Private video. Sign in if you've been granted access to this video. Use --cookies-from-browser")).toEqual({
			kind: 'private',
			message: 'That video is private.'
		});
		expect(songFailure(js + 'ERROR: [youtube] aaaaaaaaaaa: This video is unavailable').kind).toBe('unavailable');
		expect(songFailure('ERROR: [youtube] abcdefghijk: Video unavailable. This video has been removed by the uploader').kind).toBe('unavailable');
		expect(
			songFailure(
				"ERROR: [generic] watch: Unable to download webpage: HTTPSConnection(host='clipper-test.invalid', port=443): Failed to resolve 'clipper-test.invalid' ([Errno 8] nodename nor servname provided, or not known) (caused by TransportError(\"...\"))"
			)
		).toEqual({ kind: 'network', message: NO_NETWORK });
	});

	it('tells the bot check from a sign-in wall', () => {
		expect(songFailure("ERROR: [youtube] abcdefghijk: Sign in to confirm you're not a bot. Use --cookies-from-browser").kind).toBe('bot');
		expect(songFailure('ERROR: [youtube] abcdefghijk: Sign in to confirm your age. This video may be inappropriate for some users.').kind).toBe('signin');
	});

	it('keeps yt-dlp’s own reason for anything else, which a newer yt-dlp may fix', () => {
		expect(
			songFailure('ERROR: [youtube] abcdefghijk: Unable to extract nsig function code; please report this issue on  https://github.com/yt-dlp/yt-dlp/issues?q= , filling out the appropriate issue template.')
		).toEqual({ kind: 'ytdlp', message: 'yt-dlp couldn’t get it: Unable to extract nsig function code' });
		expect(songFailure('ERROR: unable to download video data: HTTP Error 403: Forbidden').kind).toBe('ytdlp');
	});
});

describe('parseRelease', () => {
	const asset = (name: string) => ({ name, browser_download_url: `https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/${name}` });

	it('takes the tag, the macOS binary, and the SHA-256 sums', () => {
		expect(parseRelease({ tag_name: '2026.12.12', assets: [asset('yt-dlp.exe'), asset('yt-dlp_macos'), asset('yt-dlp_macos.zip'), asset('SHA2-256SUMS')] })).toEqual({
			tag: '2026.12.12',
			binary: asset('yt-dlp_macos').browser_download_url,
			sums: asset('SHA2-256SUMS').browser_download_url
		});
	});

	it('refuses a release without them', () => {
		expect(parseRelease({ tag_name: '2026.12.12', assets: [asset('yt-dlp_macos')] })).toBeNull();
		expect(parseRelease({ message: 'API rate limit exceeded' })).toBeNull();
		expect(parseRelease(null)).toBeNull();
	});
});

describe('checksumFor', () => {
	const sums = [
		'64dc23fcd1838b1c085d20b4e60c63add7d8847f93348f58f28dc91ddf9a07cf  yt-dlp',
		'1f5896e8d8f6a29c97ce1b9831923284cbe852d086a52b9d7286065e5bbed619  yt-dlp_macos',
		'29148ce37b511c90c7df1972b0c42746b20eef22dfc307224a1364ca3b5e1991  yt-dlp_macos.zip',
		''
	].join('\n');

	it('finds the line for the exact file name', () => {
		expect(checksumFor(sums, 'yt-dlp_macos')).toBe('1f5896e8d8f6a29c97ce1b9831923284cbe852d086a52b9d7286065e5bbed619');
		expect(checksumFor(sums, 'yt-dlp_linux')).toBeNull();
	});
});

describe('songStatus', () => {
	it('says what the download is doing', () => {
		expect(songStatus({ status: 'fetching', update: false })).toBe('Getting yt-dlp…');
		expect(songStatus({ status: 'downloading', title: null, fraction: 0 })).toBe('Finding the video…');
		expect(songStatus({ status: 'downloading', title: 'At Night', fraction: 0.426 })).toBe('Downloading At Night… 42%');
		expect(songStatus({ status: 'done', file: 'At Night.m4a', existed: false })).toBe('Added At Night.m4a to the music folder.');
		expect(songStatus({ status: 'done', file: 'At Night.m4a', existed: true })).toBe('At Night.m4a is already in the music folder.');
	});
});
