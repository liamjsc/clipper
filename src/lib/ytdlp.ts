/** A pasted link, as the one watch URL clipper hands yt-dlp, or why it isn't one video. */
export type VideoLink = { ok: true; id: string; url: string } | { ok: false; error: string };

export const NOT_A_VIDEO = 'That isn’t a link to a YouTube video.';
export const PLAYLIST = 'That’s a playlist. Paste a single video.';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);

/** Takes youtube.com/watch, youtu.be, and shorts links, with or without the scheme. A video opened from a playlist is the video alone. */
export function parseVideoUrl(text: string): VideoLink {
	const trimmed = text.trim();
	let url: URL;
	try {
		url = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
	} catch {
		return { ok: false, error: NOT_A_VIDEO };
	}
	const host = url.hostname.toLowerCase();
	const [first, second] = url.pathname.split('/').filter(Boolean);
	let id: string | null | undefined = null;
	if (host === 'youtu.be') id = first;
	else if (YOUTUBE_HOSTS.has(host)) {
		if (first === 'watch') id = url.searchParams.get('v');
		else if (first === 'shorts') id = second;
		if (!id && (first === 'playlist' || url.searchParams.has('list'))) return { ok: false, error: PLAYLIST };
	}
	return id && VIDEO_ID.test(id) ? { ok: true, id, url: `https://www.youtube.com/watch?v=${id}` } : { ok: false, error: NOT_A_VIDEO };
}

const TITLE = 'clipper-title ';
const PROGRESS = 'clipper-progress ';
const FILE = 'clipper-file ';

/**
 * The yt-dlp arguments that put one video's audio in the music folder as an m4a, by way of a temp
 * folder. `node` solves YouTube's JavaScript challenges: without a runtime, yt-dlp fell back to a
 * client whose downloads YouTube refused with a 403 on 2 of 5 tries.
 */
export function ytdlpArgs(o: { url: string; music: string; temp: string; cache: string; ffmpeg: string | null; node: string }): string[] {
	return [
		'--ignore-config',
		'--no-playlist',
		'--no-overwrites',
		'--no-mtime',
		'--cache-dir',
		o.cache,
		...(o.ffmpeg ? ['--ffmpeg-location', o.ffmpeg] : []),
		'--js-runtimes',
		`node:${o.node}`,
		'-f',
		'bestaudio[ext=m4a]/bestaudio/best',
		'-x',
		'--audio-format',
		'm4a',
		'--audio-quality',
		'0',
		'-P',
		`home:${o.music}`,
		'-P',
		`temp:${o.temp}`,
		'-o',
		'%(title)s.%(ext)s',
		'--newline',
		'--progress',
		'--progress-template',
		`download:${PROGRESS}%(progress.downloaded_bytes)s %(progress.total_bytes,progress.total_bytes_estimate)s`,
		'--print',
		`pre_process:${TITLE}%(title)s`,
		'--print',
		`after_move:${FILE}%(filepath)s`,
		'--',
		o.url
	];
}

/** A line of `ytdlpArgs`' output that clipper reads: the video's title, how much has arrived, and the song's path at the end. */
export type YtdlpLine = { kind: 'title'; title: string } | { kind: 'progress'; fraction: number } | { kind: 'file'; path: string };

export function readLine(line: string): YtdlpLine | null {
	if (line.startsWith(TITLE)) return { kind: 'title', title: line.slice(TITLE.length).trim() };
	if (line.startsWith(FILE)) return { kind: 'file', path: line.slice(FILE.length).trim() };
	if (!line.startsWith(PROGRESS)) return null;
	const [done, total] = line.slice(PROGRESS.length).trim().split(' ').map(Number);
	return total > 0 && done >= 0 ? { kind: 'progress', fraction: Math.min(1, done / total) } : null;
}

/** Why a download failed. Only `ytdlp`, a failure in yt-dlp itself, may go away with a newer yt-dlp. */
export type SongFailure = 'network' | 'private' | 'unavailable' | 'bot' | 'signin' | 'ytdlp';

export const NO_NETWORK = 'No network. Check the internet connection and try again.';

/** First match wins, so a network error that mentions a video, and a private video's "sign in", read as what they are. */
const FAILURES: [Exclude<SongFailure, 'ytdlp'>, RegExp, string][] = [
	[
		'network',
		/nodename nor servname|Failed to resolve|getaddrinfo|Network is unreachable|Connection refused|Connection reset|timed out|Unable to connect|Errno (8|50|51|60|61)\b/i,
		NO_NETWORK
	],
	['private', /private video|video is private/i, 'That video is private.'],
	['bot', /not a bot/i, 'YouTube is refusing downloads from this Mac for now. Try again later.'],
	['signin', /sign in|age-restricted|members-only|join this channel/i, 'YouTube shows that video only to signed-in accounts, so clipper can’t get it.'],
	['unavailable', /unavailable|been removed|no longer available|been terminated|does not exist|HTTP Error 404/i, 'That video is unavailable. It may have been removed.']
];

/** Reads yt-dlp's stderr: which failure it was, and the sentence to show. */
export function songFailure(stderr: string): { kind: SongFailure; message: string } {
	const errors = stderr.split('\n').filter((l) => l.startsWith('ERROR:'));
	const last = errors.at(-1) ?? stderr.trim().split('\n').at(-1) ?? '';
	for (const [kind, pattern, message] of FAILURES) if (pattern.test(last)) return { kind, message };
	const reason = last
		.replace(/^ERROR:\s*/, '')
		.replace(/^\[[^\]]+\]\s*[\w-]+:\s*/, '')
		.replace(/;?\s*please report this issue.*$/is, '')
		.trim();
	return { kind: 'ytdlp', message: `yt-dlp couldn’t get it: ${reason || 'it stopped with no reason given'}` };
}

/** The newest yt-dlp release's tag and the download URLs clipper needs, from GitHub's latest-release reply. */
export type YtdlpRelease = { tag: string; binary: string; sums: string };

export const YTDLP_ASSET = 'yt-dlp_macos';

export function parseRelease(reply: unknown): YtdlpRelease | null {
	const r = (reply ?? {}) as { tag_name?: unknown; assets?: unknown };
	const assets = Array.isArray(r.assets) ? (r.assets as { name?: unknown; browser_download_url?: unknown }[]) : [];
	const url = (name: string) => assets.find((a) => a.name === name)?.browser_download_url;
	const binary = url(YTDLP_ASSET);
	const sums = url('SHA2-256SUMS');
	return typeof r.tag_name === 'string' && typeof binary === 'string' && typeof sums === 'string' ? { tag: r.tag_name, binary, sums } : null;
}

/** The SHA-256 a `SHA2-256SUMS` file gives for `name`, in lowercase hex. */
export function checksumFor(sums: string, name: string): string | null {
	for (const line of sums.split('\n')) {
		const [hash, file] = line.trim().split(/\s+\*?/);
		if (file === name && /^[0-9a-f]{64}$/i.test(hash)) return hash.toLowerCase();
	}
	return null;
}

/**
 * A song download, as the job queue keeps it: waiting for another download, getting or updating
 * yt-dlp, downloading (no title until yt-dlp has found the video), done, or failed.
 */
export type SongJob =
	| { status: 'queued' }
	| { status: 'fetching'; update: boolean }
	| { status: 'downloading'; title: string | null; fraction: number }
	| { status: 'done'; file: string; existed: boolean }
	| { status: 'failed'; error: string };

/** The Music status line for a download. */
export function songStatus(job: SongJob): string {
	switch (job.status) {
		case 'queued':
			return 'Waiting for the download before it…';
		case 'fetching':
			return job.update ? 'Updating yt-dlp, then trying again…' : 'Getting yt-dlp…';
		case 'downloading':
			return job.title === null ? 'Finding the video…' : `Downloading ${job.title}… ${Math.floor(job.fraction * 100)}%`;
		case 'done':
			return job.existed ? `${job.file} is already in the music folder.` : `Added ${job.file} to the music folder.`;
		case 'failed':
			return job.error;
	}
}
