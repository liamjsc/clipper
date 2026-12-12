<script lang="ts">
	import { enhance } from '$app/forms';

	/** A session's name, edited in place. Enter or leaving the field saves it, and an empty name goes back to the date. */
	let { id, name, label = 'Session name' }: { id: number; name: string; label?: string } = $props();
</script>

<form method="POST" action="/?/renameSession" use:enhance={() => async ({ update }) => update({ reset: false })} class="session-name">
	<input type="hidden" name="sessionId" value={id} />
	<input
		name="name"
		value={name}
		aria-label={label}
		spellcheck="false"
		onchange={(e) => e.currentTarget.form?.requestSubmit()}
		onkeydown={(e) => {
			if (e.key !== 'Escape') return;
			e.currentTarget.value = name;
			e.currentTarget.blur();
		}}
	/>
</form>

<style>
	.session-name { display: contents; }
	input {
		width: 100%;
		min-width: 0;
		padding: 0;
		border: 1px solid transparent;
		border-radius: 3px;
		background: transparent;
		font: inherit;
		letter-spacing: inherit;
		text-transform: inherit;
		color: inherit;
	}
	input:hover { border-color: var(--line-strong); }
	input:focus { outline: none; border-color: var(--accent); background: var(--sunk); }
</style>
