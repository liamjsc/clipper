export type ByteRange = { start: number; end: number };

/** Parses a single-range `Range` header. `null` means serve the whole file; `'invalid'` means 416. */
export function parseRange(header: string | null, size: number): ByteRange | null | 'invalid' {
	if (!header) return null;
	const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
	if (!m || (m[1] === '' && m[2] === '')) return 'invalid';
	if (m[1] === '') {
		const suffix = Number(m[2]);
		if (suffix === 0) return 'invalid';
		return { start: Math.max(0, size - suffix), end: size - 1 };
	}
	const start = Number(m[1]);
	const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
	if (start >= size || end < start) return 'invalid';
	return { start, end };
}
