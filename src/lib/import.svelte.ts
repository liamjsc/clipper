import type { UploadCheck } from './upload.ts';

/** Where copied videos go: a session, a new session, or (null) the session each recording time picks. */
export type ImportTarget = number | 'new' | null;

/** One offered file, from the server's check to added, skipped, refused, or failed. */
export type Step =
	| { kind: 'skipped'; reason: string }
	| { kind: 'refused'; reason: string }
	| { kind: 'waiting' }
	| { kind: 'copying'; sent: number }
	| { kind: 'reading' }
	| { kind: 'added'; sessionId: number; sessionName: string; seconds: number }
	| { kind: 'failed'; reason: string };

export type Upload = { key: number; name: string; size: number; step: Step };

const ACTIVE: ReadonlySet<Step['kind']> = new Set(['waiting', 'copying', 'reading']);

/**
 * Copies dropped or picked videos into the library through `POST /api/import`, one at a time, with
 * progress. `onadded` runs after each video is imported, with the session it went to.
 */
export class Importer {
	uploads = $state<Upload[]>([]);
	/** Why nothing was copied, such as too little space. */
	problem = $state<string | null>(null);
	/** True while files are dragged over the window. */
	dragging = $state(false);

	#target: () => ImportTarget;
	#onadded: (sessionId: number) => unknown;
	#files = new Map<number, File>();
	#requests = new Map<number, XMLHttpRequest>();
	#next = 0;
	#chain: Promise<unknown> = Promise.resolve();

	constructor(target: () => ImportTarget, onadded: (sessionId: number) => unknown) {
		this.#target = target;
		this.#onadded = onadded;
	}

	get busy(): boolean {
		return this.uploads.some((u) => ACTIVE.has(u.step.kind));
	}

	/** Asks the server which files it takes, then copies those in order. Rows from finished batches are dropped. */
	async offer(files: readonly File[]): Promise<void> {
		if (files.length === 0) return;
		this.problem = null;
		let check: UploadCheck;
		try {
			const res = await fetch('/api/import/check', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ files: files.map((f) => ({ name: f.name, size: f.size })) })
			});
			if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? `HTTP ${res.status}`);
			check = await res.json();
		} catch (e) {
			this.problem = e instanceof TypeError ? "Can't reach clipper's server." : (e as Error).message;
			return;
		}
		const batch = check.files.map((f, i): Upload => {
			const key = this.#next++;
			const v = f.verdict;
			const step: Step =
				v.kind === 'have' ? { kind: 'skipped', reason: v.reason }
				: v.kind === 'refused' ? { kind: 'refused', reason: v.reason }
				: check.fits ? { kind: 'waiting' }
				: { kind: 'refused', reason: 'Not copied: too little space.' };
			if (step.kind === 'waiting') this.#files.set(key, files[i]);
			return { key, name: f.name, size: f.size, step };
		});
		this.uploads = [...this.uploads.filter((u) => ACTIVE.has(u.step.kind)), ...batch];
		this.problem = check.problem;
		let target = this.#target();
		for (const u of batch) {
			if (u.step.kind !== 'waiting') continue;
			this.#chain = this.#chain.then(async () => {
				const placed = await this.#send(u.key, target);
				if (placed && target === 'new') target = placed.sessionId;
			});
		}
		await this.#chain;
	}

	/** Stops a copy in progress, or one still waiting. The server deletes the part it wrote. */
	cancel(key: number): void {
		const xhr = this.#requests.get(key);
		if (xhr) xhr.abort();
		else if (this.#files.delete(key)) this.#set(key, { kind: 'failed', reason: 'Cancelled.' });
	}

	#set(key: number, step: Step): void {
		this.uploads = this.uploads.map((u) => (u.key === key ? { ...u, step } : u));
	}

	#send(key: number, target: ImportTarget): Promise<{ sessionId: number; sessionName: string } | null> {
		const file = this.#files.get(key);
		if (!file) return Promise.resolve(null);
		return new Promise((done) => {
			const xhr = new XMLHttpRequest();
			const params = new URLSearchParams({ name: file.name, size: String(file.size) });
			if (target !== null) params.set('session', String(target));
			const started = performance.now();
			const finish = (step: Step, placed: { sessionId: number; sessionName: string } | null) => {
				this.#files.delete(key);
				this.#requests.delete(key);
				this.#set(key, step);
				done(placed);
			};
			xhr.upload.onprogress = (e) => this.#set(key, e.loaded < file.size ? { kind: 'copying', sent: e.loaded } : { kind: 'reading' });
			xhr.onload = async () => {
				const body = JSON.parse(xhr.responseText || '{}');
				if (xhr.status !== 201) return finish({ kind: 'failed', reason: body.message ?? `HTTP ${xhr.status}` }, null);
				const seconds = (performance.now() - started) / 1000;
				await this.#onadded(body.sessionId);
				finish({ kind: 'added', sessionId: body.sessionId, sessionName: body.sessionName, seconds }, body);
			};
			xhr.onerror = () => finish({ kind: 'failed', reason: "Can't reach clipper's server." }, null);
			xhr.onabort = () => finish({ kind: 'failed', reason: 'Cancelled.' }, null);
			xhr.open('POST', `/api/import?${params}`);
			xhr.setRequestHeader('content-type', 'application/octet-stream');
			this.#requests.set(key, xhr);
			this.#set(key, { kind: 'copying', sent: 0 });
			xhr.send(file);
		});
	}
}

/** How many mounted drop zones use each importer. Only the first one listens on the window. */
const mounted = new WeakMap<Importer, { count: number; detach: () => void }>();

/**
 * While `node` is on the page, files dragged anywhere over the window can be dropped to import
 * them. A drop that misses would otherwise make Chrome open the video in place of clipper. Two
 * zones for one importer share one set of listeners, so a drop is offered once.
 */
export function dropFiles(_node: HTMLElement, importer: Importer) {
	const held = mounted.get(importer);
	if (held) held.count++;
	else mounted.set(importer, { count: 1, detach: listen(importer) });
	return {
		destroy() {
			const h = mounted.get(importer)!;
			if (--h.count > 0) return;
			h.detach();
			mounted.delete(importer);
		}
	};
}

function listen(importer: Importer): () => void {
	let depth = 0;
	const files = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
	const events: Record<string, (e: DragEvent) => void> = {
		dragenter: (e) => {
			if (!files(e)) return;
			e.preventDefault();
			depth++;
			importer.dragging = true;
		},
		dragover: (e) => {
			if (!files(e)) return;
			e.preventDefault();
			e.dataTransfer!.dropEffect = 'copy';
		},
		dragleave: (e) => {
			if (!files(e)) return;
			depth = Math.max(0, depth - 1);
			if (depth === 0) importer.dragging = false;
		},
		drop: (e) => {
			if (!files(e)) return;
			e.preventDefault();
			depth = 0;
			importer.dragging = false;
			void importer.offer([...e.dataTransfer!.files]);
		}
	};
	for (const [name, fn] of Object.entries(events)) window.addEventListener(name, fn as EventListener);
	return () => {
		for (const [name, fn] of Object.entries(events)) window.removeEventListener(name, fn as EventListener);
	};
}
