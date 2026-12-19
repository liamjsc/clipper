import { untrack } from 'svelte';
import { frameContaining, seekTime } from './timecode.ts';
import { lineAt, lineLength, lineStarts, timelineDuration, type Line } from './timeline.ts';

/** A line with what playing it needs: the proxy it plays from and that file's frame rate. */
export type PlayLine = Line & { sourceId: number; fps: number };

/** What a deck shows: a line, and the time in its file of the frame it is on. */
export type Shown = { line: PlayLine; sourceS: number };

/** One of the two <video> elements: the line it is cued to, and whether the cue has landed. */
type Deck = {
	video: HTMLVideoElement;
	line: number;
	sourceId: number | null;
	token: number;
	cued: Promise<boolean> | null;
	ready: boolean;
};

const settle = (v: HTMLVideoElement, event: string) =>
	new Promise<boolean>((resolve) => {
		const done = (ok: boolean) => () => {
			v.removeEventListener(event, yes);
			v.removeEventListener('error', no);
			resolve(ok);
		};
		const yes = done(true);
		const no = done(false);
		v.addEventListener(event, yes);
		v.addEventListener('error', no);
	});

/**
 * Plays a draft's lines in order from the proxies. Two <video> elements take turns: the one on
 * screen plays a line while the other waits on the next line's first frame, and they swap at each
 * line end, so a cut lands within a frame or two. `t` is the playhead on the reel's clock, opening
 * title included, the same clock the render's frames run on.
 */
export class ReelPlayback {
	t = $state(0);
	playing = $state(false);
	/** The deck on screen, 0 or 1. */
	active = $state(0);
	/** What each deck shows, kept current every frame while it plays, so each can wear its own line's crop. */
	shown = $state.raw<(Shown | null)[]>([null, null]);

	#lines = $state.raw<PlayLine[]>([]);
	#titleS = $state(0);
	#starts: number[] = [];
	#decks: Deck[] = [];
	#run = 0;
	#raf = 0;
	/** The display's frame interval, from rAF. */
	#vsync = 1 / 60;
	/**
	 * How long after `play()` a video's frames start moving on screen, learned at each start. In
	 * Chrome it was about 60 ms, which held the first frame of every line that long, so the waiting
	 * deck is started this long before its cut.
	 */
	#lag = 0.05;

	get duration(): number {
		return timelineDuration(this.#lines, this.#titleS);
	}

	get titleS(): number {
		return this.#titleS;
	}

	attach(a: HTMLVideoElement, b: HTMLVideoElement): () => void {
		this.#decks = [a, b].map((video) => ({ video, line: -1, sourceId: null, token: 0, cued: null, ready: false }));
		this.shown = [null, null];
		untrack(() => this.#cueAt(this.t));
		return () => {
			this.#stop();
			this.#decks = [];
		};
	}

	/** New lines or title length. The playhead stays where it is, inside the new length. */
	load(lines: readonly PlayLine[], titleS: number): void {
		untrack(() => {
			this.#lines = [...lines];
			this.#titleS = titleS;
			this.#starts = lineStarts(this.#lines, titleS);
			for (const d of this.#decks) d.line = -1;
			const wasPlaying = this.playing;
			this.#stop();
			this.t = Math.min(this.t, this.duration);
			this.#cueAt(this.t);
			if (wasPlaying) this.play();
		});
	}

	toggle(): void {
		if (this.playing) this.pause();
		else this.play();
	}

	play(): void {
		if (this.playing || this.#lines.length === 0 || this.#decks.length === 0) return;
		if (this.t >= this.duration - 1e-3) this.seek(0);
		this.playing = true;
		void this.#go(++this.#run);
	}

	pause(): void {
		if (!this.playing) return;
		this.#stop();
		this.#cueAt(this.t);
	}

	/** Steps the playhead by whole frames of the line it is in. */
	step(frames: number): void {
		const place = lineAt(this.#lines, this.t, this.#titleS);
		const fps = place?.kind === 'line' ? this.#lines[place.index].fps : 30;
		this.seek(this.t + frames / fps + Math.sign(frames) * 1e-4);
	}

	/** Shows one frame of a line's file without moving the playhead, as a trim handle drags. */
	show(line: PlayLine, sourceS: number): void {
		this.#stop();
		const deck = this.#decks[this.active];
		if (deck) deck.cued = this.#cue(deck, -1, sourceS, line);
	}

	/** Moves the playhead to `t` seconds of the reel. Playback carries on from there. */
	seek(t: number): void {
		const wasPlaying = this.playing;
		this.#stop();
		this.t = Math.max(0, Math.min(this.duration, t));
		this.#cueAt(this.t);
		if (wasPlaying) this.play();
	}

	#stop(): void {
		this.#run++;
		cancelAnimationFrame(this.#raf);
		for (const d of this.#decks) if (!d.video.paused) d.video.pause();
		this.playing = false;
	}

	/** Cues the deck on screen to `t`, and the other deck to the start of the line after it. */
	#cueAt(t: number): void {
		const place = lineAt(this.#lines, t, this.#titleS);
		if (!place || this.#lines.length === 0 || this.#decks.length === 0) return;
		const index = place.kind === 'line' ? place.index : 0;
		const line = this.#lines[index];
		const [on, off] = [this.#decks[this.active], this.#decks[1 - this.active]];
		on.cued = this.#cue(on, index, place.kind === 'line' ? line.inS + place.offsetS : line.inS);
		if (index + 1 < this.#lines.length) off.cued = this.#cue(off, index + 1, this.#lines[index + 1].inS);
	}

	/**
	 * Loads a line's proxy into a deck if needed and seeks it to the frame at `sourceS`. Resolves
	 * false if a later cue replaced it. `line` is the line at `index`, or a line being trimmed.
	 */
	async #cue(deck: Deck, index: number, sourceS: number, line = this.#lines[index]): Promise<boolean> {
		const token = ++deck.token;
		const v = deck.video;
		deck.line = index;
		deck.ready = false;
		this.#show(deck, line, sourceS);
		if (deck.sourceId !== line.sourceId) {
			deck.sourceId = line.sourceId;
			const loaded = settle(v, 'loadedmetadata');
			v.src = `/media/proxy/${line.sourceId}`;
			if (!(await loaded) || token !== deck.token) return false;
		}
		const frame = Math.min(frameContaining(sourceS, line.fps), Math.round(line.outS * line.fps) - 1);
		const target = seekTime(frame, line.fps);
		if (Math.abs(v.currentTime - target) >= 0.25 / line.fps || v.seeking) {
			const seeked = settle(v, 'seeked');
			v.currentTime = target;
			if (!(await seeked)) return false;
		}
		deck.ready = token === deck.token;
		return deck.ready;
	}

	/**
	 * Plays a deck, and learns `#lag` from when its first moving frame reaches the screen: had it
	 * started at once, frame k after the cued one would show k frames after `play()`.
	 */
	#start(deck: Deck): void {
		const v = deck.video;
		if (!v.paused) return;
		const at = performance.now();
		const fps = this.#lines[deck.line].fps;
		const from = frameContaining(v.currentTime, fps);
		void v.play().catch(() => undefined);
		if (!('requestVideoFrameCallback' in v)) return;
		const token = deck.token;
		const seen: VideoFrameRequestCallback = (_now, meta) => {
			if (token !== deck.token || v.paused) return;
			const k = Math.round(meta.mediaTime * fps) - from;
			if (k <= 0) return void v.requestVideoFrameCallback(seen);
			const lag = (meta.expectedDisplayTime - at) / 1000 - k / fps;
			this.#lag = Math.min(0.2, Math.max(0, 0.5 * this.#lag + 0.5 * lag));
		};
		v.requestVideoFrameCallback(seen);
	}

	async #go(run: number): Promise<void> {
		const place = lineAt(this.#lines, this.t, this.#titleS);
		if (!place) return this.#stop();
		if (place.kind === 'title') {
			const started = performance.now() - place.offsetS * 1000;
			const titleEnd = this.#starts[0];
			const first = this.#decks[this.active];
			await new Promise<void>((resolve) => {
				const tick = (now: number) => {
					if (run !== this.#run) return resolve();
					this.t = Math.min(titleEnd, (now - started) / 1000);
					if (first.line === 0 && first.ready && titleEnd - this.t <= this.#lag) this.#start(first);
					if (this.t >= titleEnd) return resolve();
					this.#raf = requestAnimationFrame(tick);
				};
				this.#raf = requestAnimationFrame(tick);
			});
			if (run !== this.#run) return;
		}
		const deck = this.#decks[this.active];
		const index = place.kind === 'line' ? place.index : 0;
		if (deck.line !== index || !(await deck.cued)) {
			deck.cued = this.#cue(deck, index, this.#lines[index].inS);
			if (!(await deck.cued)) return;
		}
		if (run !== this.#run) return;
		this.#start(deck);
		this.#follow(run);
	}

	/**
	 * Moves the playhead with the deck on screen, and puts the waiting deck on screen in the display
	 * frame where the line's out frame would show. Each frame the deck presents says when it reaches
	 * the screen, which tells when the out frame would. `currentTime` alone was a display frame
	 * behind the compositor about half the time, and the out frame showed. Until the deck presents a
	 * frame, the cut goes by `currentTime`.
	 */
	#follow(run: number): void {
		const deck = this.#decks[this.active];
		const waiting = this.#decks[1 - this.active];
		const i = deck.line;
		const line = this.#lines[i];
		const outFrame = Math.round(line.outS * line.fps);
		/** When the out frame would reach the screen, on the rAF clock. */
		let outAt = 0;
		const watch: VideoFrameRequestCallback = (_now, meta) => {
			if (run !== this.#run || deck.line !== i) return;
			outAt = meta.expectedDisplayTime + ((outFrame - Math.round(meta.mediaTime * line.fps)) / line.fps) * 1000;
			deck.video.requestVideoFrameCallback(watch);
		};
		if ('requestVideoFrameCallback' in deck.video) deck.video.requestVideoFrameCallback(watch);
		let last = 0;
		const tick = (now: number) => {
			if (run !== this.#run) return;
			if (last) this.#vsync = Math.min(1 / 30, Math.max(1 / 240, 0.9 * this.#vsync + 0.1 * ((now - last) / 1000)));
			last = now;
			const frameMs = this.#vsync * 1000;
			const c = deck.video.currentTime;
			this.t = this.#starts[i] + Math.max(0, Math.min(lineLength(line), c - line.inS));
			this.#show(deck, line, c);
			const due = outAt ? outAt - frameMs - now : (line.outS - this.#vsync - 0.25 / line.fps - c) * 1000;
			if (waiting.line === i + 1 && waiting.ready && due + frameMs - this.#lag * 1000 <= frameMs / 2) this.#start(waiting);
			if (due <= frameMs / 2) {
				if (i + 1 >= this.#lines.length) {
					this.#stop();
					this.t = this.duration;
					return;
				}
				this.#swap(i + 1, run);
				return;
			}
			this.#raf = requestAnimationFrame(tick);
		};
		this.#raf = requestAnimationFrame(tick);
	}

	#show(deck: Deck, line: PlayLine, sourceS: number): void {
		const i = this.#decks.indexOf(deck);
		this.shown = this.shown.map((s, k) => (k === i ? { line, sourceS } : s));
	}

	/** Puts the waiting deck on screen playing line `next`, and cues the other one to the line after. */
	#swap(next: number, run: number): void {
		const old = this.#decks[this.active];
		const deck = this.#decks[1 - this.active];
		const start = () => {
			if (run !== this.#run) return;
			this.#start(deck);
			this.active = 1 - this.active;
			old.video.pause();
			if (next + 1 < this.#lines.length) old.cued = this.#cue(old, next + 1, this.#lines[next + 1].inS);
			this.#follow(run);
		};
		if (deck.line === next && deck.cued) {
			void deck.cued.then((ok) => {
				if (ok) start();
				else if (run === this.#run) {
					deck.cued = this.#cue(deck, next, this.#lines[next].inS);
					void deck.cued.then(start);
				}
			});
			return;
		}
		old.video.pause();
		deck.cued = this.#cue(deck, next, this.#lines[next].inS);
		void deck.cued.then(start);
	}
}
