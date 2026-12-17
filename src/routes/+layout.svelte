<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	import BrowseHost from '$lib/components/BrowseHost.svelte';

	let { children } = $props();

	const nav = [
		{ href: '/', label: 'Videos' },
		{ href: '/clips', label: 'Clips' },
		{ href: '/highlights', label: 'Highlights' },
		{ href: '/players', label: 'Players' },
		{ href: '/settings', label: 'Settings' }
	];
	const current = (href: string) =>
		href === '/'
			? page.url.pathname === '/' || page.url.pathname.startsWith('/sessions') || page.url.pathname.startsWith('/import')
			: page.url.pathname.startsWith(href);
</script>

<svelte:head><title>clipper</title></svelte:head>

<header class="top">
	<a class="brand" href="/">clipper</a>
	<nav>
		{#each nav as item (item.href)}
			<a href={item.href} class:on={current(item.href)}>{item.label}</a>
		{/each}
	</nav>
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
</style>
