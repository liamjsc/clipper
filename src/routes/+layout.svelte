<script lang="ts">
	import '../app.css';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import BrowseHost from '$lib/components/BrowseHost.svelte';
	import { DIRECTIONS, direction, syncDirection, type Direction } from '$lib/ui.svelte';

	let { children } = $props();

	const nav = [
		{ href: '/', label: 'Library' },
		{ href: '/highlights', label: 'Highlights' },
		{ href: '/players', label: 'Players' }
	];
	const current = (href: string) =>
		href === '/'
			? page.url.pathname === '/' || page.url.pathname.startsWith('/sessions') || page.url.pathname.startsWith('/import')
			: page.url.pathname.startsWith(href);
	const inEditor = $derived(/^\/sessions\/[^/]+\/sources\//.test(page.url.pathname));

	$effect(() => {
		void page.url.search;
		syncDirection();
	});

	function pick(key: Direction) {
		const url = new URL(page.url);
		url.searchParams.set('ui', key);
		goto(url, { replaceState: true, noScroll: true, keepFocus: true });
	}
</script>

<svelte:head><title>clipper</title></svelte:head>

<header class="top">
	<a class="brand" href="/">clipper</a>
	<nav>
		{#each nav as item (item.href)}
			<a href={item.href} class:on={current(item.href)}>{item.label}</a>
		{/each}
	</nav>
	{#if !inEditor && page.url.pathname !== '/players' && page.url.pathname !== '/highlights'}
		<div class="switch" role="group" aria-label="Library layout" data-testid="ui-switch">
			<span class="faint">Layout</span>
			{#each Object.entries(DIRECTIONS) as [key, label] (key)}
				<button class:on={direction() === key} onclick={() => pick(key as Direction)}>
					<span class="mono">{key.toUpperCase()}</span>
					{label}
				</button>
			{/each}
		</div>
	{/if}
</header>

{@render children()}

<BrowseHost />

<style>
	.top {
		display: flex;
		align-items: center;
		gap: 24px;
		height: 44px;
		padding: 0 16px;
		border-bottom: 1px solid var(--line);
		background: var(--surface);
	}
	.brand {
		font-weight: 700;
		letter-spacing: 0.02em;
		text-decoration: none;
		color: var(--accent);
	}
	nav { display: flex; gap: 4px; }
	nav a {
		padding: 4px 10px;
		border-radius: var(--radius-sm);
		color: var(--ink-soft);
		text-decoration: none;
	}
	nav a:hover { color: var(--ink); }
	nav a.on { color: var(--ink); background: var(--raised); }
	.switch {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 2px;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		font-size: 12px;
	}
	.switch > span { padding: 0 8px 0 6px; }
	.switch button {
		display: flex;
		gap: 6px;
		align-items: center;
		height: 24px;
		padding: 0 10px;
		border: none;
		border-radius: 4px;
		background: none;
		color: var(--ink-soft);
		cursor: pointer;
	}
	.switch button:hover { color: var(--ink); }
	.switch button.on { background: var(--raised); color: var(--ink); }
	.switch button.on .mono { color: var(--accent); }
</style>
