<script lang="ts">
	import type { SpriteIndex } from '$lib/ffmpeg';
	import { spriteTile } from '$lib/sprite';

	/** One frame of a video from its sprite sheet, `height` px tall, or an empty box until its proxy is ready. */
	let { id, sprite, seconds = 0, height, dim = false }: { id: number; sprite: SpriteIndex | null; seconds?: number; height: number; dim?: boolean } = $props();

	const tile = $derived(sprite ? spriteTile(sprite, seconds, height) : null);
</script>

<span class="thumb" class:dim style:height="{height}px" style:width="{tile?.width ?? (height * 16) / 9}px">
	{#if tile}
		<span
			style:width="{tile.width}px"
			style:height="{tile.height}px"
			style:background-image="url(/media/thumbs/{id})"
			style:background-size={tile.size}
			style:background-position={tile.position}
		></span>
	{/if}
</span>

<style>
	.thumb { display: block; flex: none; overflow: hidden; background: var(--sunk); }
	.thumb span { display: block; background-repeat: no-repeat; }
	.dim span { opacity: 0.45; }
</style>
