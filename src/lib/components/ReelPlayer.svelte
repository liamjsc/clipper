<script lang="ts" module>
	import type { Rect, Size } from '$lib/crop';
	import type { PreviewSong } from '$lib/reelplayer.svelte';

	/** The rect being framed on the stage, over the full frame, and where its changes go. */
	export type Framing = { rect: Rect; source: Size; onchange: (rect: Rect, live: boolean) => void };

	/** The song under the preview: its file, where it starts and how long it is, and its volume. */
	export type StageSong = PreviewSong & { src: string; gain: number };
</script>

<script lang="ts">
	import CropOverlay from '$lib/components/CropOverlay.svelte';
	import { cssTransform, rectAt, type Crop } from '$lib/crop';
	import { TITLE_DIM, TITLE_FADE_IN_S, TITLE_FADE_OUT_S, titleLayout } from '$lib/ffmpeg';
	import { SongFollower, type ReelPlayback } from '$lib/reelplayer.svelte';
	import { REEL_FPS, titleFrames } from '$lib/reels';
	import { formatTimecode } from '$lib/timecode';
	import { lineLength } from '$lib/timeline';

	/**
	 * The stage a reel previews on, with the opening title drawn the way the render draws it. Each
	 * deck shows its line's crop, read live from `cropOf` so a drag shows at once. With `framing`,
	 * the stage shows the full frame and the rect being framed instead. The clips play at `volume`,
	 * and `song` plays under them in step with the playhead, where the render puts it.
	 */
	let {
		player,
		name,
		muted = false,
		volume = 1,
		song = null,
		cropOf,
		framing = null
	}: { player: ReelPlayback; name: string; muted?: boolean; volume?: number; song?: StageSong | null; cropOf: (clipId: number) => Crop | null; framing?: Framing | null } = $props();

	let a = $state<HTMLVideoElement>();
	let b = $state<HTMLVideoElement>();
	$effect(() => {
		if (a && b) return player.attach(a, b);
	});
	$effect(() => {
		for (const deck of [a, b]) if (deck) deck.volume = volume;
	});

	let songDeck = $state<HTMLAudioElement>();
	const follower = $derived(songDeck ? new SongFollower(songDeck) : null);
	const startS = $derived(song?.startS ?? 0);
	const songS = $derived(song?.songS ?? Infinity);
	$effect(() => {
		follower?.follow(player.t, player.moving, { startS, songS });
	});
	$effect(() => {
		if (songDeck && song) songDeck.volume = song.gain;
	});

	const layout = $derived(titleLayout(name));
	const titleEnd = $derived(titleFrames(player.titleS) / REEL_FPS);
	const inTitle = $derived(titleEnd > 0 && player.t < titleEnd);
	const card = $derived(inTitle ? Math.min(1, Math.max(0, (player.titleS - player.t) / TITLE_FADE_OUT_S)) : 0);
	const black = $derived(inTitle && player.playing ? Math.max(0, 1 - player.t / TITLE_FADE_IN_S) : 0);
	const clock = (s: number) => formatTimecode(Math.round(s * REEL_FPS), REEL_FPS);

	/** The transform each deck wears: its line's crop at the frame it is on, the render's own math. */
	const transforms = $derived(
		player.shown.map((s) => {
			const crop = s && !framing ? cropOf(s.line.clipId) : null;
			return s && crop ? cssTransform(rectAt(crop, (s.sourceS - s.line.inS) / lineLength(s.line))) : null;
		})
	);
</script>

<div class="player">
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div class="stage" role="button" tabindex="-1" aria-label={player.playing ? 'Pause' : 'Play'} onclick={() => player.toggle()} data-stage>
		<!-- svelte-ignore a11y_media_has_caption -->
		<video bind:this={a} class:on={player.active === 0} style:transform={transforms[0]} {muted} playsinline preload="auto" data-deck="0"></video>
		<!-- svelte-ignore a11y_media_has_caption -->
		<video bind:this={b} class:on={player.active === 1} style:transform={transforms[1]} {muted} playsinline preload="auto" data-deck="1"></video>
		{#if inTitle}
			<svg viewBox="0 0 1920 1080" style:opacity={card} aria-hidden="true" data-title>
				<rect width="1920" height="1080" fill="black" opacity={TITLE_DIM} />
				{#each layout.lines as line (line.baseline)}
					<text x="960" y={line.baseline} font-size={layout.fontSize}>{line.text}</text>
				{/each}
			</svg>
		{/if}
		{#if black > 0}<div class="black" style:opacity={black}></div>{/if}
		{#if framing}<CropOverlay rect={framing.rect} source={framing.source} onchange={framing.onchange} />{/if}
		{#if song}<audio bind:this={songDeck} src={song.src} preload="auto" data-song></audio>{/if}
	</div>
	<div class="bar">
		<button class="play" data-play onclick={() => player.toggle()} aria-label={player.playing ? 'Pause' : 'Play'}>{player.playing ? '❚❚' : '▶'}</button>
		<span class="mono time" data-clock><b>{clock(player.t)}</b> / {clock(player.duration)}</span>
	</div>
</div>

<style>
	.player { display: grid; gap: 6px; }
	.stage { position: relative; aspect-ratio: 16 / 9; background: black; border-radius: var(--radius-sm); overflow: hidden; cursor: pointer; }
	.stage video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; opacity: 0; transform-origin: 0 0; }
	.stage video.on { opacity: 1; }
	svg, .black { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
	.black { background: black; }
	text { fill: white; font-family: Arial, Helvetica, sans-serif; font-weight: 700; text-anchor: middle; }
	.bar { display: flex; align-items: center; gap: 10px; font-size: 12px; }
	.play { width: 28px; height: 24px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--raised); cursor: pointer; font-size: 11px; }
	.time { color: var(--ink-soft); }
	.time b { color: var(--ink); font-weight: 600; }
</style>
