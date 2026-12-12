<script lang="ts">
	import { enhance } from '$app/forms';
	import { PLAYER_HOTKEYS, RESERVED_KEYS } from '$lib/domain';

	let { data, form } = $props();

	const reserved = Object.keys(RESERVED_KEYS).map((k) => k.toUpperCase()).join(', ');
</script>

<svelte:head><title>Players · clipper</title></svelte:head>

<main class="page">
	{#if form?.error}<p class="banner">{form.error}</p>{/if}

	<section>
		<h1>Players</h1>
		<p class="soft">Hotkeys 1 to 9 and 0 pick the player after an action key in the scrubber. Giving a taken key to someone moves it.</p>
		<ul class="rows">
			{#each data.players as p (p.id)}
				<li>
					<form method="POST" action="?/savePlayer" use:enhance class="line">
						<input type="hidden" name="id" value={p.id} />
						<input class="field name" name="name" value={p.name} required aria-label="Name" />
						<select class="field key" name="hotkey" value={p.hotkey ?? ''} aria-label="Hotkey">
							<option value="">none</option>
							{#each PLAYER_HOTKEYS as k (k)}<option value={k}>{k}</option>{/each}
						</select>
						<button class="btn small">Save</button>
						<a class="btn small" href="/highlights?player={p.id}" data-highlights={p.id}>Highlights</a>
						<button class="btn small danger" formaction="?/deletePlayer" formnovalidate>Delete</button>
					</form>
				</li>
			{/each}
			<li>
				<form method="POST" action="?/savePlayer" use:enhance class="line add">
					<input class="field name" name="name" placeholder="New player" required aria-label="New player name" />
					<select class="field key" name="hotkey" aria-label="Hotkey" value={PLAYER_HOTKEYS.find((k) => !data.players.some((p) => p.hotkey === k)) ?? ''}>
						<option value="">none</option>
						{#each PLAYER_HOTKEYS as k (k)}<option value={k}>{k}</option>{/each}
					</select>
					<button class="btn small primary">Add player</button>
				</form>
			</li>
		</ul>
	</section>

	<section>
		<h2>Actions</h2>
		<p class="soft">An action's key tags the selected clip in the scrubber. The editor already uses {reserved}.</p>
		<ul class="rows">
			{#each data.actions as a (a.id)}
				<li data-action={a.key}>
					<form method="POST" action="?/saveAction" use:enhance class="line">
						<input type="hidden" name="id" value={a.id} />
						<input class="field letter mono" name="key" value={a.key.toUpperCase()} required maxlength="1" aria-label="Key" />
						<input class="field name" name="label" value={a.label} required aria-label="Name" />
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
					<form method="POST" action="?/saveGym" use:enhance class="line">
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
	.page { max-width: 640px; margin: 0 auto; padding: 24px 16px 64px; display: grid; gap: 28px; }
	h1 { font-size: 20px; }
	h2 { font-size: 16px; }
	section > p { margin: 4px 0 12px; }
	.rows { display: grid; gap: 6px; }
	.line { display: flex; gap: 6px; align-items: center; }
	.name { flex: 1; min-width: 160px; }
	.key { width: 80px; }
	.letter { width: 44px; text-align: center; text-transform: uppercase; }
	.count { width: 56px; font-size: 12px; text-align: right; }
	.add .field { border-style: dashed; }
</style>
