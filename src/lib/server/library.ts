import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const LIBRARY = resolve(process.env.CLIPPER_LIBRARY || join(homedir(), 'Clipper'));

export const paths = {
	raw: join(LIBRARY, 'raw'),
	proxy: join(LIBRARY, 'proxy'),
	thumbs: join(LIBRARY, 'thumbs'),
	clips: join(LIBRARY, 'clips'),
	db: join(LIBRARY, 'clipper.db')
};

export const FFMPEG = process.env.FFMPEG || 'ffmpeg';
export const FFPROBE = process.env.FFPROBE || 'ffprobe';

export function ensureLibrary(): void {
	for (const dir of [paths.raw, paths.proxy, paths.thumbs, paths.clips]) {
		mkdirSync(dir, { recursive: true });
	}
}

export type Tools = { ffmpeg: boolean; ffprobe: boolean };

export function checkTools(): Tools {
	const works = (bin: string) => spawnSync(bin, ['-version'], { stdio: 'ignore' }).status === 0;
	return { ffmpeg: works(FFMPEG), ffprobe: works(FFPROBE) };
}
