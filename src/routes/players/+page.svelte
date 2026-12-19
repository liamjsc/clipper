<script lang="ts">
	import type { SubmitFunction } from '@sveltejs/kit';
	import { enhance } from '$app/forms';
	import { clipsUrl } from '$lib/clipFilter';
	import { RESERVED_KEYS } from '$lib/domain';
	import { PAD_MAX_S } from '$lib/reels';

	let { data, form } = $props();

	const reserved = Object.keys(RESERVED_KEYS).map((k) => k.toUpperCase()).join(', ');

	/** A saved row keeps what it shows. Svelte drops the inputs' value attributes, so enhance's reset would empty them. */
	const keep: SubmitFunction = () => ({ update }) => update({ reset: false });

	const SIDES = [
		['padBeforeS', 'before'],
		['padAfterS', 'after']
	] as const;
</script>

<svelte:head><title>Players · clipper</title></svelte:head>

{#snippet padding(a: { padBeforeS: number | null; padAfterS: number | null })}
	<span class="pad" title="Seconds a highlight keeps before and after this action's clips. Blank uses the highlight's padding.">
		<span class="faint">Highlight padding</span>
		{#each SIDES as [name, side] (name)}
			<input class="field secs mono" type="number" {name} value={a[name] ?? ''} min="0" max={PAD_MAX_S} step="0.05" placeholder={side} aria-label="Highlight padding {side}, seconds" />
		{/each}
	</span>
{/snippet}

<main class="page">
	{#if form?.error}<p class="banner">{form.error}</p>{/if}

	<section>
		<h1>Players</h1>
		<ul class="rows">
			{#each data.players as p (p.id)}
				<li>
					<form method="POST" action="?/savePlayer" use:enhance={keep} class="line">
						<input type="hidden" name="id" value={p.id} />
						<input class="field name" name="name" value={p.name} required aria-label="Name" />
						<button class="btn small">Save</button>
						<a class="btn small" href={clipsUrl({ playerIds: [p.id] })} data-clips={p.id}>Clips</a>
						<a class="btn small" href="/highlights?player={p.id}" data-highlights={p.id}>Highlights</a>
						<button class="btn small danger" formaction="?/deletePlayer" formnovalidate>Delete</button>
					</form>
				</li>
			{/each}
			<li>
				<form method="POST" action="?/savePlayer" use:enhance class="line add">
					<input class="field name" name="name" placeholder="New player" required aria-label="New player name" />
					<button class="btn small primary">Add player</button>
				</form>
			</li>
		</ul>
	</section>

	<section>
		<h2>Actions</h2>
		<p class="soft">
			An action's key tags the selected clip in the scrubber. The editor already uses {reserved}. An action's own padding, when set, overrides the
			highlight's padding for clips tagged with it.
		</p>
		<ul class="rows">
			{#each data.actions as a (a.id)}
				<li data-action={a.key}>
					<form method="POST" action="?/saveAction" use:enhance={keep} class="line">
						<input type="hidden" name="id" value={a.id} />
						<input class="field letter mono" name="key" value={a.key.toUpperCase()} required maxlength="1" aria-label="Key" />
						<input class="field name" name="label" value={a.label} required aria-label="Name" />
						{@render padding(a)}
						<span class="faint count">{a.tags} {a.tags === 1 ? 'tag' : 'tags'}</span>
						<button class="btn small">Save</button>
						<button class="btn small danger" formaction="?/deleteAction" formnovalidate>Delete</button>
					</form>
				</li>
			{/each}
			<li>
				<form method="POST" action="?/saveAction" use:enhance class="line add">
					<input class="field letter mono" name="key" placeholder="Key" required maxlength="1" aria-label="New action key" />
					<input class="field name" name="label" placeholder="New action" required aria-label="New action name" />
					{@render padding({ padBeforeS: null, padAfterS: null })}
					<button class="btn small primary">Add action</button>
				</form>
			</li>
		</ul>
	</section>

	<section>
		<h2>Gyms</h2>
		<ul class="rows">
			{#each data.gyms as g (g.id)}
				<li>
					<form method="POST" action="?/saveGym" use:enhance={keep} class="line">
						<input type="hidden" name="id" value={g.id} />
						<input class="field name" name="name" value={g.name} required aria-label="Gym name" />
						<button class="btn small">Save</button>
						<button class="btn small danger" formaction="?/deleteGym" formnovalidate>Delete</button>
					</form>
				</li>
			{/each}
			<li>
				<form method="POST" action="?/saveGym" use:enhance class="line add">
					<input class="field name" name="name" placeholder="New gym" required aria-label="New gym" />
					<button class="btn small primary">Add</button>
				</form>
			</li>
		</ul>
	</section>
</main>

<style>
	.page { max-width: 680px; margin: 0 auto; padding: 24px 16px 64px; display: grid; gap: 28px; }
	h1 { font-size: 20px; }
	h2 { font-size: 16px; }
	section > p { margin: 4px 0 12px; }
	.rows { display: grid; gap: 6px; }
	:is(h1, h2) + .rows { margin-top: 12px; }
	.line { display: flex; gap: 6px; align-items: center; }
	/* A set width keeps the input's own width out of the row's minimum, so an Actions row fits. */
	.name { flex: 1; width: 120px; min-width: 120px; }
	.letter { width: 44px; padding: 0; text-align: center; text-transform: uppercase; }
	.count { width: 56px; font-size: 12px; text-align: right; }
	.pad { display: flex; gap: 4px; align-items: center; font-size: 12px; white-space: nowrap; }
	.secs { width: 76px; padding: 0 10px; text-align: right; appearance: textfield; }
	.secs::-webkit-inner-spin-button { display: none; }
	.add .field { border-style: dashed; border-color: var(--line-strong); }
</style>
