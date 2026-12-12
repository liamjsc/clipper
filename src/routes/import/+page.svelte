<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import FootagePanel from '$lib/components/FootagePanel.svelte';
	import ImportZone from '$lib/components/ImportZone.svelte';
	import { Importer } from '$lib/import.svelte';
	import { count } from '$lib/library';
	import { sessionUrl } from '$lib/sessions';

	let { data } = $props();

	const importer = new Importer(() => invalidateAll());

	/** How many videos went to each session. */
	const placed = $derived.by(() => {
		const by = new Map<number, { name: string; videos: number }>();
		for (const u of importer.uploads) {
			if (u.step.kind !== 'added') continue;
			const s = by.get(u.step.sessionId) ?? { name: u.step.sessionName, videos: 0 };
			s.videos++;
			by.set(u.step.sessionId, s);
		}
		return [...by];
	});
</script>

<svelte:head><title>Import videos · clipper</title></svelte:head>

<main class="imp">
	<a class="back soft" href="/">‹ Library</a>
	<header>
		<h1>Import videos</h1>
		<p class="soft">clipper copies the videos into its library, so a camera’s SD card is safe to eject once they’re in.</p>
	</header>

	<ol class="steps">
		<li>
			<span class="num mono">1</span>
			<div class="body">
				<h2>Drop or choose the videos</h2>
				<p class="soft">Each one joins the session of the day it was recorded.</p>
				<ImportZone {importer} variant="stage" title="Drop videos here" hint="From Finder or straight off the SD card. .mp4 and .mov, any size." />
			</div>
		</li>
		<li class:dim={placed.length === 0 || importer.busy}>
			<span class="num mono">2</span>
			<div class="body">
				<h2>Done</h2>
				{#if placed.length && !importer.busy}
					<ul class="placed">
						{#each placed as [id, s] (id)}
							<li>{count(s.videos, 'video')} added to <a href={sessionUrl(id)}>{s.name}</a></li>
						{/each}
					</ul>
					<p class="soft">Each one gets a scrubbing proxy in the background. <a href="/">Back to the Library</a></p>
				{:else}
					<p class="faint">The sessions they went to show here.</p>
				{/if}
			</div>
		</li>
	</ol>

	<section class="inplace">
		<h2>Or read a folder in place</h2>
		<p class="soft">For footage already on this Mac or a drive, add its folder. clipper reads the videos where they are and never changes them.</p>
		<FootagePanel view={data} />
	</section>
</main>

<style>
	.imp { max-width: 860px; margin: 0 auto; padding: 20px 16px 64px; display: grid; gap: 22px; }
	.back { font-size: 13px; text-decoration: none; width: max-content; }
	h1 { font-size: 24px; }
	header p { margin-top: 4px; }
	h2 { font-size: 15px; }
	.steps { display: grid; gap: 18px; }
	.steps > li { display: grid; grid-template-columns: 32px 1fr; gap: 14px; }
	.num {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border: 1px solid var(--line-strong);
		border-radius: 50%;
		font-size: 13px;
		color: var(--ink-soft);
	}
	.body { display: grid; gap: 10px; min-width: 0; }
	.dim { opacity: 0.55; }
	.placed { display: grid; gap: 4px; font-size: 15px; }
	.placed a { color: var(--clip); }
	.inplace { display: grid; gap: 8px; padding-top: 18px; border-top: 1px solid var(--line); }
</style>
