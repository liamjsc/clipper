export function formatBytes(bytes: number): string {
	if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
	if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
	if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB`;
	return `${bytes} B`;
}

/** Bytes in decimal gigabytes, as Settings' Storage table shows them: "16.6 GB", "0.42 GB", "< 0.01 GB". */
export function formatGB(bytes: number): string {
	const gb = bytes / 1e9;
	if (bytes === 0) return '0 GB';
	if (gb < 0.01) return '< 0.01 GB';
	return `${gb.toFixed(gb < 1 ? 2 : 1)} GB`;
}

export function formatFps(fps: number): string {
	return Number.isInteger(fps) ? String(fps) : fps.toFixed(2);
}

export function formatRecorded(iso: string): string {
	return new Date(iso).toLocaleString(undefined, {
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit'
	});
}

/** A session's start in local time: "Thu, Jul 9, 2026, 8:53 PM". */
export function formatWhen(iso: string): string {
	return new Date(iso).toLocaleString(undefined, {
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		hour: 'numeric',
		minute: '2-digit'
	});
}

/** A video's length as a player shows it: "0:26", "1:52", "1:02:03". */
export function formatLength(seconds: number): string {
	const whole = Math.max(0, Math.round(seconds));
	const h = Math.floor(whole / 3600);
	const m = Math.floor((whole % 3600) / 60);
	const s = String(whole % 60).padStart(2, '0');
	return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
