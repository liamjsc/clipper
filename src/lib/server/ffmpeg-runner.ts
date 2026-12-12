import { spawn } from 'node:child_process';
import { setPriority } from 'node:os';
import { progressSeconds } from '../ffmpeg.ts';
import { FFMPEG } from './library.ts';

export type RunResult = { ok: boolean; error: string };

type Child = ReturnType<typeof spawn>;
const live = new Set<Child>();
process.once('exit', () => {
	for (const child of live) child.kill('SIGKILL');
});

/**
 * Runs ffmpeg at low CPU priority so a proxy encode never starves the scrubber, reporting
 * progress as a fraction of `durationS`. Aborting `signal` kills it.
 */
export function runFfmpeg(
	args: string[],
	durationS: number,
	onFraction: (f: number) => void,
	signal: AbortSignal
): Promise<RunResult> {
	return new Promise((resolve) => {
		const child = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'], signal });
		live.add(child);
		try {
			if (child.pid) setPriority(child.pid, 10);
		} catch {
			// The process may already have exited; priority is best effort.
		}
		let stderr = '';
		child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
			const s = progressSeconds(chunk);
			if (s !== null && durationS > 0) onFraction(Math.min(1, s / durationS));
		});
		child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
			stderr = (stderr + chunk).slice(-4000);
		});
		child.on('error', (e) => {
			live.delete(child);
			resolve({ ok: false, error: e.message });
		});
		child.on('close', (code) => {
			live.delete(child);
			resolve({ ok: code === 0, error: stderr.trim() || `ffmpeg exited with ${code}` });
		});
	});
}
