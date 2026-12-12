<script lang="ts">
	import { onMount } from 'svelte';
	import type { BrowseMode, Listing } from '$lib/browse';

	let {
		mode,
		title,
		hint,
		onchoose,
		onclose
	}: {
		mode: BrowseMode;
		title: string;
		hint: string;
		/** Throws with a message to show when the choice fails. */
		onchoose: (path: string) => Promise<void>;
		onclose: () => void;
	} = $props();

	let dialog = $state<HTMLDialogElement>();
	let listing = $state<Listing | null>(null);
	let typed = $state('');
	let picked = $state<string | null>(null);
	let problem = $state('');
	let busy = $state(false);

	const choice = $derived(mode === 'folder' ? (listing?.path ?? null) : picked);

	let latest = 0;
	async function go(path: string) {
		const request = ++latest;
		problem = '';
		const res = await fetch(`/api/browse?mode=${mode}&path=${encodeURIComponent(path)}`);
		const body = await res.json();
		if (request !== latest) return;
		if (!res.ok) {
			problem = body.message;
			return;
		}
		listing = body;
		typed = body.path;
		picked = body.selected;
	}

	async function choose(path: string | null) {
		if (!path || busy) return;
		busy = true;
		problem = '';
		try {
			await onchoose(path);
		} catch (e) {
			problem = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
		}
	}

	onMount(() => {
		dialog?.showModal();
		go('');
	});
</script>

<dialog bind:this={dialog} class="browser" {onclose}>
	<header>
		<h2>{title}</h2>
		<p class="soft">{hint}</p>
	</header>

	<div class="chips">
		{#each listing?.shortcuts ?? [] as s (s.path)}
			<button type="button" class="chip" class:on={listing?.path === s.path} onclick={() => go(s.path)}>{s.label}</button>
		{/each}
	</div>

	<form
		class="where"
		onsubmit={(e) => {
			e.preventDefault();
			go(typed);
		}}
	>
		<button type="button" class="btn small" disabled={!listing?.parent} onclick={() => listing?.parent && go(listing.parent)}>↑ Up</button>
		<input class="field mono" bind:value={typed} aria-label="Path" spellcheck="false" autocomplete="off" />
		<button class="btn small">Go</button>
	</form>

	{#if problem}<p class="problem">{problem}</p>{/if}

	<ul class="rows">
		{#each listing?.entries ?? [] as e (e.path)}
			<li>
				{#if e.kind === 'dir'}
					<button type="button" class="row" onclick={() => go(e.path)}>{e.name}/</button>
				{:else}
					<button
						type="button"
						class="row file"
						class:picked={picked === e.path}
						onclick={() => (picked = e.path)}
						ondblclick={() => choose(e.path)}>{e.name}</button
					>
				{/if}
			</li>
		{:else}
			<li class="none faint">
				{#if !listing}Loading…{:else if mode === 'file'}No folders or video files here.{:else}No folders here.{/if}
			</li>
		{/each}
	</ul>

	<footer>
		<span class="choice mono soft" title={choice ?? ''}>{choice ?? 'Pick a video file.'}</span>
		<button type="button" class="btn" onclick={() => dialog?.close()}>Cancel</button>
		<button type="button" class="btn primary" disabled={!choice || busy} onclick={() => choose(choice)}>
			{busy ? 'Choosing…' : 'Choose'}
		</button>
	</footer>
</dialog>

<style>
	.browser {
		width: min(680px, calc(100vw - 32px));
		height: min(600px, calc(100vh - 64px));
		padding: 0;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--surface);
		color: var(--ink);
	}
	.browser[open] { display: flex; flex-direction: column; }
	.browser::backdrop { background: rgb(0 0 0 / 60%); }
	header { padding: 14px 16px 0; }
	h2 { font-size: 15px; }
	header p { font-size: 13px; margin-top: 2px; }
	.chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 12px 16px 0; }
	.chip { cursor: pointer; }
	.chip:hover, .chip.on { border-color: var(--accent); color: var(--accent); }
	.where { display: flex; gap: 6px; padding: 10px 16px; border-bottom: 1px solid var(--line); }
	.where .btn { height: 30px; }
	.where input { flex: 1; min-width: 0; }
	.problem { margin: 8px 16px 0; color: var(--danger); font-size: 13px; }
	.rows { flex: 1; min-height: 0; overflow-y: auto; padding: 6px 8px; }
	.row {
		display: block;
		width: 100%;
		padding: 5px 8px;
		border: none;
		border-radius: var(--radius-sm);
		background: none;
		text-align: left;
		font-family: var(--font-mono);
		font-size: 13px;
		cursor: pointer;
	}
	.row:hover { background: var(--raised); }
	.row.file { color: var(--ink-soft); }
	.row.picked { background: var(--accent-soft); color: var(--ink); }
	.none { padding: 12px 8px; font-size: 13px; }
	footer { display: flex; align-items: center; gap: 8px; padding: 10px 16px; border-top: 1px solid var(--line); }
	.choice { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
</style>
