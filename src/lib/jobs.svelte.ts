import { invalidateAll } from '$app/navigation';
import type { VideoState } from './facts.ts';

type Jobs = { running: { kind: string; id: number; fraction: number } | null; sources: { id: number; proxyStatus: string }[] };

/**
 * While any video waits for its proxy, polls the job queue every second for the running proxy's
 * progress, and reloads the page's data when a video's proxy status changes. Create it while a
 * component initializes.
 */
export class ProxyWatch {
	#jobs = $state<Jobs | null>(null);

	constructor(videos: () => readonly { id: number; state: VideoState; proxyStatus: string }[]) {
		$effect(() => {
			if (!videos().some((v) => v.state === 'queued' || v.state === 'encoding')) return;
			const timer = setInterval(async () => {
				const next: Jobs = await fetch('/api/jobs').then((r) => r.json());
				this.#jobs = next;
				const shown = new Map(videos().map((v) => [v.id, v.proxyStatus]));
				if (next.sources.some((s) => shown.has(s.id) && shown.get(s.id) !== s.proxyStatus)) await invalidateAll();
			}, 1000);
			return () => clearInterval(timer);
		});
	}

	/** Whole percent of the proxy now encoding for video `id`, or 0. */
	percent(id: number): number {
		const r = this.#jobs?.running;
		return r?.kind === 'proxy' && r.id === id ? Math.floor(r.fraction * 100) : 0;
	}
}
