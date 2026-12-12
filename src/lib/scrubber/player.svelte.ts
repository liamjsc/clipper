import { frameContaining, seekTime, toFrame } from '../timecode.ts';
import { shuttle, type Transport, type TransportKey } from '../transport.ts';

type Seekable = HTMLVideoElement & { fastSeek?: (time: number) => void };

/**
 * Drives one <video>. `frame` is the playhead the user controls and moves at once; the video
 * follows with at most one seek in flight, always to the newest target, so the picture keeps
 * up as fast as the decoder allows and never queues stale seeks. `shown` is the frame on screen.
 */
export class Player {
	readonly fps: number;
	readonly frames: number;

	frame = $state(0);
	shown = $state(0);
	transport = $state<Transport>({ kind: 'paused' });
	scrubbing = $state(false);

	#video: Seekable | null = null;
	#target: number | null = null;
	#inFlight = false;
	#raf = 0;

	constructor(fps: number, frames: number) {
		this.fps = fps;
		this.frames = frames;
	}

	clamp(frame: number): number {
		return Math.max(0, Math.min(this.frames - 1, Math.round(frame)));
	}

	attach(video: HTMLVideoElement): () => void {
		const v = (this.#video = video as Seekable);
		const fromClock = () => this.clamp(frameContaining(v.currentTime, this.fps));
		const onSeeked = () => {
			this.#inFlight = false;
			if (!hasFrameCallback) this.shown = fromClock();
			this.#flush();
		};
		const native = () => this.transport.kind === 'forward' && this.transport.rate === 1;
		const onTime = () => {
			this.shown = fromClock();
			if (native()) this.frame = this.shown;
		};
		const onEnded = () => this.#apply({ kind: 'paused' });
		const onMeta = () => this.#flush();

		const hasFrameCallback = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
		let handle = 0;
		const onFrame: VideoFrameRequestCallback = (_now, meta) => {
			this.shown = this.clamp(toFrame(meta.mediaTime, this.fps));
			if (native()) this.frame = this.shown;
			handle = v.requestVideoFrameCallback(onFrame);
		};
		if (hasFrameCallback) handle = v.requestVideoFrameCallback(onFrame);
		else v.addEventListener('timeupdate', onTime);

		v.addEventListener('seeked', onSeeked);
		v.addEventListener('ended', onEnded);
		v.addEventListener('loadedmetadata', onMeta);
		return () => {
			cancelAnimationFrame(this.#raf);
			if (hasFrameCallback) v.cancelVideoFrameCallback(handle);
			v.removeEventListener('timeupdate', onTime);
			v.removeEventListener('seeked', onSeeked);
			v.removeEventListener('ended', onEnded);
			v.removeEventListener('loadedmetadata', onMeta);
			this.#video = null;
		};
	}

	press(key: TransportKey): void {
		this.#apply(shuttle(this.transport, key));
	}

	pause(): void {
		if (this.transport.kind !== 'paused') this.#apply({ kind: 'paused' });
	}

	/** Moves the playhead to a frame, pausing playback. */
	seek(frame: number): void {
		this.pause();
		this.#moveTo(frame);
	}

	step(delta: number): void {
		this.seek(this.frame + delta);
	}

	beginScrub(): void {
		this.pause();
		this.scrubbing = true;
	}

	scrubTo(frame: number): void {
		this.#moveTo(frame);
	}

	endScrub(): void {
		this.scrubbing = false;
		this.#target = this.frame;
		this.#flush();
	}

	/** Plays [from, to) once at 1x, then stops on the clip's last frame. */
	playRange(from: number, to: number): void {
		const v = this.#video;
		if (!v) return;
		this.seek(from);
		this.#apply({ kind: 'forward', rate: 1 });
		const stop = () => {
			if (this.transport.kind !== 'forward') return;
			if (this.frame >= to - 1) {
				this.seek(to - 1);
				return;
			}
			this.#raf = requestAnimationFrame(stop);
		};
		this.#raf = requestAnimationFrame(stop);
	}

	#moveTo(frame: number): void {
		this.frame = this.clamp(frame);
		this.#target = this.frame;
		this.#flush();
	}

	#flush(): void {
		const v = this.#video;
		if (!v || this.#inFlight || this.#target === null || v.readyState < HTMLMediaElement.HAVE_METADATA) return;
		const time = seekTime(this.#target, this.fps);
		this.#target = null;
		this.#inFlight = true;
		if (this.scrubbing && v.fastSeek) v.fastSeek(time);
		else v.currentTime = time;
	}

	#apply(next: Transport): void {
		const v = this.#video;
		cancelAnimationFrame(this.#raf);
		this.transport = next;
		if (!v) return;
		if (next.kind === 'forward' && next.rate === 1) {
			v.playbackRate = 1;
			if (v.paused) v.play().catch(() => (this.transport = { kind: 'paused' }));
			return;
		}
		if (!v.paused) {
			v.pause();
			this.frame = this.shown;
		}
		if (next.kind !== 'paused') this.#walk(next.kind === 'forward' ? next.rate : -next.rate);
	}

	/**
	 * Shuttle by seeking every display frame. Measured in Chrome, this shows a new picture on
	 * every display frame at 2x to 8x in both directions, where native playbackRate showed 30 to
	 * 45 per second; it is also the only way to play backwards. 1x plays natively, with sound.
	 */
	#walk(rate: number): void {
		const start = this.frame;
		const t0 = performance.now();
		const tick = (now: number) => {
			if (this.transport.kind === 'paused') return;
			const frame = this.clamp(start + ((now - t0) / 1000) * rate * this.fps);
			this.#moveTo(frame);
			if (frame === 0 || frame === this.frames - 1) {
				this.transport = { kind: 'paused' };
				return;
			}
			this.#raf = requestAnimationFrame(tick);
		};
		this.#raf = requestAnimationFrame(tick);
	}
}
