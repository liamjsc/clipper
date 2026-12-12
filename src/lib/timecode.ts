/**
 * Frame math. The scrubber keeps the playhead as an integer frame. Stored clip times are the
 * frame's start in seconds, rounded to milliseconds; rounding back to a frame is exact for any
 * frame rate under 1000.
 */

export function round3(seconds: number): number {
	return Math.round(seconds * 1000) / 1000;
}

/** Frame whose start is at `seconds` (stored clip times, rVFC mediaTime). */
export function toFrame(seconds: number, fps: number): number {
	return Math.round(seconds * fps);
}

/** Frame on screen at an arbitrary media time such as `video.currentTime`. */
export function frameContaining(seconds: number, fps: number): number {
	return Math.floor(seconds * fps + 1e-4);
}

/** Start of a frame, as stored. */
export function frameStart(frame: number, fps: number): number {
	return round3(frame / fps);
}

/** Seek target in the middle of a frame, so decoders never land on its neighbour. */
export function seekTime(frame: number, fps: number): number {
	return (frame + 0.5) / fps;
}

export function frameCount(durationS: number, fps: number): number {
	return Math.max(1, Math.round(durationS * fps));
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** `mm:ss.ff` (or `h:mm:ss.ff`), where ff counts frames within the second. */
export function formatTimecode(frame: number, fps: number): string {
	const whole = Math.floor(frame / fps + 1e-9);
	const ff = frame - Math.ceil(whole * fps - 1e-9);
	const h = Math.floor(whole / 3600);
	const m = Math.floor((whole % 3600) / 60);
	const s = whole % 60;
	const head = h > 0 ? `${h}:${pad(m)}` : pad(m);
	return `${head}:${pad(s)}.${pad(ff)}`;
}

/** `mm:ss` (or `h:mm:ss`) for whole-second labels. */
export function formatClock(seconds: number): string {
	const whole = Math.max(0, Math.floor(seconds));
	const h = Math.floor(whole / 3600);
	const m = Math.floor((whole % 3600) / 60);
	const s = whole % 60;
	return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatDuration(seconds: number): string {
	return seconds < 60 ? `${seconds.toFixed(1)}s` : formatClock(seconds);
}
