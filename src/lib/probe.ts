export type Probe = {
	durationS: number;
	fps: number;
	width: number;
	height: number;
	codec: string;
	sizeBytes: number;
	recordedAt: string | null;
};

type RawStream = {
	codec_type?: string;
	codec_name?: string;
	width?: number;
	height?: number;
	avg_frame_rate?: string;
	r_frame_rate?: string;
	duration?: string;
	tags?: { creation_time?: string };
	disposition?: { attached_pic?: number };
};
type RawProbe = {
	streams?: RawStream[];
	format?: { duration?: string; size?: string; tags?: { creation_time?: string } };
};

export function parseRate(rate: string | undefined): number | null {
	if (!rate) return null;
	const [n, d = '1'] = rate.split('/');
	const value = Number(n) / Number(d);
	return Number.isFinite(value) && value > 0 ? value : null;
}

function isoOrNull(value: string | undefined): string | null {
	if (!value) return null;
	const ms = Date.parse(value);
	return Number.isNaN(ms) || ms <= 0 ? null : new Date(ms).toISOString();
}

/** Parses `ffprobe -print_format json -show_format -show_streams` output. Throws on a file with no usable video. */
export function parseProbe(raw: unknown): Probe {
	const p = raw as RawProbe;
	const video = p.streams?.find((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1);
	if (!video) throw new Error('no video stream');
	const fps = parseRate(video.avg_frame_rate) ?? parseRate(video.r_frame_rate);
	const durationS = Number(p.format?.duration ?? video.duration);
	if (!fps) throw new Error('unknown frame rate');
	if (!(durationS > 0)) throw new Error('unknown duration');
	if (!video.width || !video.height || !video.codec_name) throw new Error('unknown video format');
	return {
		durationS,
		fps,
		width: video.width,
		height: video.height,
		codec: video.codec_name,
		sizeBytes: Number(p.format?.size ?? 0),
		recordedAt: isoOrNull(p.format?.tags?.creation_time ?? video.tags?.creation_time)
	};
}
