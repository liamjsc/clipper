<script lang="ts">
	import type { Snippet } from 'svelte';
	import { dropFiles, type Importer } from '$lib/import.svelte';
	import UploadList from './UploadList.svelte';

	let {
		importer,
		title = 'Drop videos here to copy them into the library',
		hint = 'From Finder or a camera’s SD card. Once copied, the card is safe to eject.',
		variant = 'band',
		onaddfolder,
		children
	}: {
		importer: Importer;
		title?: string;
		hint?: string;
		/** `band` is a wide strip, `rail` fits a sidebar, `stage` is the big empty-library and import-page zone. */
		variant?: 'band' | 'rail' | 'stage';
		/** Shows Add a folder beside Choose videos. */
		onaddfolder?: () => void;
		children?: Snippet;
	} = $props();

	let input = $state<HTMLInputElement>();

	/** Opens the file picker. */
	export function choose() {
		input?.click();
	}
</script>

<section class="zone {variant}" class:dragging={importer.dragging} use:dropFiles={importer} data-testid="import-zone">
	<div class="target">
		<div class="words">
			<p class="title">{importer.dragging ? 'Drop to copy into the library' : title}</p>
			{#if hint}<p class="hint">{hint}</p>{/if}
			{@render children?.()}
		</div>
		<div class="controls">
			<button class="btn primary" onclick={choose}>Choose videos</button>
			{#if onaddfolder}<button class="btn" onclick={onaddfolder}>Add a folder</button>{/if}
		</div>
		<input
			bind:this={input}
			type="file"
			multiple
			accept=".mp4,.mov,video/mp4,video/quicktime"
			hidden
			data-testid="import-input"
			onchange={(e) => {
				const el = e.currentTarget;
				void importer.offer([...(el.files ?? [])]);
				el.value = '';
			}}
		/>
	</div>
	<UploadList {importer} />
</section>

<style>
	.zone {
		display: grid;
		gap: 10px;
		padding: 12px 14px;
		border: 1px dashed var(--line-strong);
		border-radius: var(--radius);
		background: var(--surface);
		transition: border-color 0.12s, background-color 0.12s;
	}
	.zone.dragging { border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 8%, var(--surface)); }
	.target { display: flex; align-items: center; gap: 16px; }
	.words { flex: 1; min-width: 0; display: grid; gap: 2px; }
	.title { font-weight: 600; }
	.hint { color: var(--ink-soft); font-size: 13px; }
	.controls { display: flex; gap: 8px; flex: none; }
	.rail { padding: 12px; }
	.rail .target { flex-direction: column; align-items: stretch; gap: 10px; }
	.rail .title { font-size: 13px; }
	.rail .hint { font-size: 12px; }
	.rail .controls .btn { flex: 1; justify-content: center; }
	.stage { padding: 40px 32px; gap: 20px; }
	.stage .target { flex-direction: column; text-align: center; gap: 18px; }
	.stage .title { font-size: 20px; }
	.stage .hint { font-size: 14px; max-width: 56ch; margin: 4px auto 0; }
</style>
