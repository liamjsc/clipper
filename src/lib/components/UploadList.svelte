<script lang="ts">
	import { formatBytes } from '$lib/format';
	import type { Importer, Upload } from '$lib/import.svelte';
	import { sessionName, sessionUrl } from '$lib/sessions';

	let { importer }: { importer: Importer } = $props();

	const percent = (u: Upload) => (u.step.kind === 'copying' ? Math.floor((u.step.sent / u.size) * 100) : 0);
	const rate = (u: Upload) => (u.step.kind === 'added' ? `${formatBytes(u.size / u.step.seconds)}/s` : '');
</script>

{#if importer.problem}<p class="problem" role="alert">{importer.problem}</p>{/if}
{#if importer.uploads.length}
	<ul class="uploads" data-testid="uploads">
		{#each importer.uploads as u (u.key)}
			<li class={u.step.kind} data-upload={u.name} data-step={u.step.kind}>
				<span class="name mono" title={u.name}>{u.name}</span>
				<span class="size mono faint">{formatBytes(u.size)}</span>
				<span class="state">
					{#if u.step.kind === 'copying'}
						<span class="bar"><span style:width="{percent(u)}%"></span></span>
						<span class="mono">{percent(u)}%</span>
					{:else if u.step.kind === 'waiting'}
						<span class="faint">waiting</span>
					{:else if u.step.kind === 'reading'}
						<span class="soft">reading…</span>
					{:else if u.step.kind === 'added'}
						<span class="ok">✓ Added to <a href={sessionUrl(u.step.date)}>{sessionName(u.step.date)}</a></span>
						<span class="faint mono">{rate(u)}</span>
					{:else}
						<span class={u.step.kind === 'skipped' ? 'faint' : 'err'}>{u.step.reason}</span>
					{/if}
				</span>
				{#if u.step.kind === 'copying' || u.step.kind === 'waiting'}
					<button class="x" aria-label="Cancel {u.name}" onclick={() => importer.cancel(u.key)}>×</button>
				{/if}
			</li>
		{/each}
	</ul>
{/if}

<style>
	.problem { color: var(--danger); font-size: 13px; }
	.uploads { display: grid; gap: 2px; font-size: 12px; }
	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1.6fr) 16px;
		align-items: center;
		gap: 10px;
		min-height: 24px;
	}
	.name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.state { display: flex; align-items: center; gap: 8px; min-width: 0; }
	.state > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.bar { flex: 1; height: 6px; border-radius: 3px; background: var(--sunk); overflow: hidden; }
	.bar span { display: block; height: 100%; background: var(--accent); }
	.ok { color: var(--ok); }
	.ok a { color: inherit; }
	.err { color: var(--danger); }
	.x { border: none; background: none; padding: 0; color: var(--ink-faint); cursor: pointer; font-size: 14px; line-height: 1; }
	.x:hover { color: var(--danger); }
</style>
