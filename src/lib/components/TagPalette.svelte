<script lang="ts">
	import type { TagFlow } from '$lib/tagflow.svelte';

	/**
	 * The action buttons and the name field of the tag flow. `live` lights the actions row, when an
	 * action key would tag. The buttons never take focus, so keys keep working after a click.
	 */
	let { flow, actions, live }: { flow: TagFlow; actions: readonly { id: number; key: string; label: string }[]; live: boolean } = $props();

	const autofocus = (el: HTMLElement) => el.focus();
</script>

<div class="palette" data-testid="palette">
	<div class="prow" class:live data-row="actions">
		<span class="plabel">Tag</span>
		{#each actions as a (a.id)}
			<button
				class="pbtn"
				class:on={flow.pending?.actionId === a.id}
				data-action={a.key}
				onmousedown={(e) => e.preventDefault()}
				onclick={() => flow.feed({ kind: 'action', actionId: a.id })}><kbd>{a.key.toUpperCase()}</kbd>{a.label}</button
			>
		{/each}
	</div>
	<div class="prow" class:live={flow.step.kind !== 'idle'} data-row="players">
		{#if flow.step.kind === 'idle'}
			<span class="plabel" data-testid="player-label">Player</span>
			<input class="field name" disabled placeholder="An action key, then a name" aria-label="Player name" />
		{:else}
			<label class="plabel ask" for="tag-name" data-testid="player-label">{flow.fieldLabel}</label>
			<input
				id="tag-name"
				class="field name"
				data-testid="tag-name"
				bind:value={flow.query}
				use:autofocus
				oninput={(e) => (flow.highlight = e.currentTarget.value.trim() ? 0 : -1)}
				onkeydown={(e) => flow.fieldKey(e)}
				onblur={() => flow.fieldBlur()}
				placeholder="Type a name"
				autocomplete="off"
				spellcheck="false"
			/>
		{/if}
		{#each flow.suggestions as p, i (p.id)}
			<button
				class="pbtn"
				class:hi={i === flow.highlight}
				data-player={p.id}
				onmousedown={(e) => e.preventDefault()}
				onclick={() => flow.feed({ kind: 'player', playerId: p.id })}>{p.name}</button
			>
		{/each}
		{#if flow.step.kind !== 'idle' && flow.typed && !flow.suggestions.length}
			<button class="pbtn hi" data-add onmousedown={(e) => e.preventDefault()} onclick={() => void flow.addPlayer(flow.typed)}>Add '{flow.typed}'</button>
		{:else if flow.step.kind !== 'idle' && !flow.typed}
			<button class="pbtn" data-none onmousedown={(e) => e.preventDefault()} onclick={() => flow.feed({ kind: 'player', playerId: null })}
				><kbd>↵</kbd>{flow.step.kind === 'scorer' ? 'Assist only' : 'No player'}</button
			>
		{/if}
	</div>
</div>

<style>
	.palette {
		display: grid;
		gap: 4px;
	}
	.prow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
		padding: 4px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		opacity: 0.6;
	}
	.prow.live {
		border-color: var(--accent);
		background: var(--accent-soft);
		opacity: 1;
	}
	.plabel {
		width: 100%;
		font-size: 11px;
		color: var(--ink-soft);
	}
	.plabel.ask { color: var(--accent); font-weight: 600; }
	.name { font-size: 15px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
	.prow .name { width: 100%; height: 28px; }
	.pbtn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 26px;
		padding: 0 8px 0 4px;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius-sm);
		background: var(--raised);
		font-size: 13px;
		cursor: pointer;
		white-space: nowrap;
	}
	.pbtn:hover { border-color: var(--ink-faint); }
	.pbtn.on, .pbtn.hi { border-color: var(--accent); background: var(--accent); color: var(--accent-ink); font-weight: 600; }
	.pbtn.on kbd { background: none; border-color: var(--accent-ink); color: var(--accent-ink); }
	.pbtn[data-player] { padding: 0 8px; }
</style>
