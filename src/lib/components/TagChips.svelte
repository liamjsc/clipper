<script lang="ts">
	import type { FlowTag, TagFlow } from '$lib/tagflow.svelte';

	/** A clip's tags, each with ×, and the tag waiting for its player. */
	let {
		flow,
		clipId,
		tags,
		label,
		removable = true
	}: { flow: TagFlow; clipId: number; tags: readonly FlowTag[]; label: (tag: FlowTag) => string; removable?: boolean } = $props();
</script>

{#if tags.length || flow.pending?.clipId === clipId}
	<div class="chips">
		{#each tags as tag (tag.id)}
			<span class="chip small">
				{label(tag)}
				{#if removable}<button class="x" aria-label="Remove tag" onclick={() => flow.removeTag(tag.id)}>×</button>{/if}
			</span>
		{/each}
		{#if flow.pending?.clipId === clipId}
			<span class="chip small pending" title="Not saved until you pick a player, or press Enter for none">{flow.pendingAction?.label} ·&nbsp;?</span>
		{/if}
	</div>
{/if}

<style>
	.chips { display: flex; flex-wrap: wrap; gap: 3px; }
	.chip.small { height: 18px; padding: 0 6px; font-size: 11px; }
	.chip.pending { border-style: dashed; color: var(--ink-soft); }
	.x {
		border: none;
		background: none;
		padding: 0;
		cursor: pointer;
		color: var(--ink-faint);
		font-size: 13px;
		line-height: 1;
	}
	.x:hover { color: var(--danger); }
</style>
