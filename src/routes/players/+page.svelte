<script lang="ts">
	import { enhance } from '$app/forms';
	import { PLAYER_HOTKEYS } from '$lib/domain';

	let { data, form } = $props();
</script>

<svelte:head><title>Players · clipper</title></svelte:head>

<main class="page">
	<section>
		<h1>Players</h1>
		<p class="soft">Hotkeys 1 to 9 and 0 pick the player after an action key in the scrubber. Giving a taken key to someone moves it.</p>
		{#if form?.error}<p class="banner">{form.error}</p>{/if}
		<table>
			<thead>
				<tr><th>Name</th><th>#</th><th>Team</th><th>Hotkey</th><th></th></tr>
			</thead>
			<tbody>
				{#each data.players as p (p.id)}
					<tr>
						<td colspan="5">
							<form method="POST" action="?/savePlayer" use:enhance class="line">
								<input type="hidden" name="id" value={p.id} />
								<input class="field name" name="name" value={p.name} required aria-label="Name" />
								<input class="field num" name="number" value={p.number ?? ''} aria-label="Number" />
								<select class="field" name="teamId" value={p.teamId ? String(p.teamId) : ''} aria-label="Team">
									<option value="">no team</option>
									{#each data.teams as t (t.id)}<option value={String(t.id)}>{t.name}</option>{/each}
								</select>
								<select class="field key" name="hotkey" value={p.hotkey ?? ''} aria-label="Hotkey">
									<option value="">none</option>
									{#each PLAYER_HOTKEYS as k (k)}<option value={k}>{k}</option>{/each}
								</select>
								<button class="btn small">Save</button>
								<button class="btn small danger" formaction="?/deletePlayer" formnovalidate>Delete</button>
							</form>
						</td>
					</tr>
				{/each}
				<tr>
					<td colspan="5">
						<form method="POST" action="?/savePlayer" use:enhance class="line add">
							<input class="field name" name="name" placeholder="New player" required aria-label="New player name" />
							<input class="field num" name="number" placeholder="#" aria-label="Number" />
							<select class="field" name="teamId" aria-label="Team">
								<option value="">no team</option>
								{#each data.teams as t (t.id)}<option value={String(t.id)}>{t.name}</option>{/each}
							</select>
							<select class="field key" name="hotkey" aria-label="Hotkey" value={PLAYER_HOTKEYS.find((k) => !data.players.some((p) => p.hotkey === k)) ?? ''}>
								<option value="">none</option>
								{#each PLAYER_HOTKEYS as k (k)}<option value={k}>{k}</option>{/each}
							</select>
							<button class="btn small primary">Add player</button>
						</form>
					</td>
				</tr>
			</tbody>
		</table>
	</section>

	{#each [{ title: 'Teams', rows: data.teams, save: '?/saveTeam', remove: '?/deleteTeam', placeholder: 'New team' }, { title: 'Gyms', rows: data.gyms, save: '?/saveGym', remove: '?/deleteGym', placeholder: 'New gym' }] as group (group.title)}
		<section>
			<h2>{group.title}</h2>
			<ul class="names">
				{#each group.rows as row (row.id)}
					<li>
						<form method="POST" action={group.save} use:enhance class="line">
							<input type="hidden" name="id" value={row.id} />
							<input class="field name" name="name" value={row.name} required aria-label="{group.title} name" />
							<button class="btn small">Save</button>
							<button class="btn small danger" formaction={group.remove} formnovalidate>Delete</button>
						</form>
					</li>
				{/each}
				<li>
					<form method="POST" action={group.save} use:enhance class="line add">
						<input class="field name" name="name" placeholder={group.placeholder} required aria-label={group.placeholder} />
						<button class="btn small primary">Add</button>
					</form>
				</li>
			</ul>
		</section>
	{/each}
</main>

<style>
	.page { max-width: 900px; margin: 0 auto; padding: 24px 16px 64px; display: grid; gap: 28px; }
	h1 { font-size: 20px; }
	h2 { font-size: 16px; margin-bottom: 8px; }
	section > p { margin: 4px 0 12px; }
	table { width: 100%; border-collapse: collapse; }
	th { text-align: left; font-size: 12px; font-weight: 500; color: var(--ink-faint); padding: 0 0 4px; }
	thead { display: none; }
	td { padding: 3px 0; }
	.line { display: flex; gap: 6px; align-items: center; }
	.name { flex: 1; min-width: 160px; }
	.num { width: 60px; }
	.key { width: 80px; }
	.add .field { border-style: dashed; }
	.names { display: grid; gap: 4px; max-width: 520px; }
</style>
