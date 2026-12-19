<script lang="ts">
	import TagChips from '$lib/components/TagChips.svelte';
	import TagPalette from '$lib/components/TagPalette.svelte';
	import type { DraftLines } from '$lib/draft.svelte';
	import type { FlowAction, FlowTag, TagFlow } from '$lib/tagflow.svelte';
	import { formatTimecode, toFrame } from '$lib/timecode';
	import { lineLength, moveLine, sameLine, trimLine, type Line } from '$lib/timeline';

	/**
	 * The selected line: its ends as timecodes in its video with nudges, its place, Reset to clip,
	 * Remove, Open video, and its clip's tags. A rendered reel's line shows its ends only. With
	 * several lines selected it shows the first one's ends, the count, and Remove for all of them.
	 */
	let {
		draft,
		line,
		clip,
		fromClip,
		href,
		flow,
		actions,
		chip,
		status
	}: {
		draft: DraftLines;
		line: Line;
		clip: { name: string; sourceFps: number; sourceDurationS: number; tags: readonly FlowTag[] };
		/** The line as its clip makes it now (`clipLine`): padded by the reel's padding and framed as the clip is. */
		fromClip: Line;
		href: string;
		flow: TagFlow;
		actions: readonly FlowAction[];
		chip: (tag: FlowTag) => string;
		status: { text: string; tone: string } | null;
	} = $props();

	const fps = $derived(clip.sourceFps);
	const many = $derived(draft.count > 1);
	const index = $derived(draft.index);
	const source = $derived({ durationS: clip.sourceDurationS, fps: clip.sourceFps });
	const NUDGES = [
		['−0.5 s', -0.5, 's'],
		['−1 f', -1, 'f'],
		['+1 f', 1, 'f'],
		['+0.5 s', 0.5, 's']
	] as const;

	function nudge(side: 'in' | 'out', by: number, unit: 'f' | 's') {
		const from = side === 'in' ? line.inS : line.outS;
		const next = trimLine(line, side, from + (unit === 'f' ? by / fps : by), source);
		if (next.inS === line.inS && next.outS === line.outS) return;
		draft.set(`nudge the ${side === 'in' ? 'start' : 'end'}`, draft.lines.map((l) => (l.clipId === line.clipId ? next : l)));
	}

	function reset() {
		draft.set('reset to the clip', draft.lines.map((l) => (l.clipId === line.clipId ? fromClip : l)));
	}

	const tc = (s: number) => formatTimecode(toFrame(s, fps), fps);
	const keep = (e: MouseEvent) => e.preventDefault();
</script>

<div class="panel" data-line-panel={line.clipId}>
	<div class="head">
		<span class="n mono">{index + 1}</span>
		<b class="name">{clip.name}</b>
		<span class="faint mono">{lineLength(line).toFixed(2)} s</span>
		{#if many}<span class="count" data-count>{draft.count} lines selected</span>{/if}
		<span class="spacer"></span>
		{#if many}
			{#if draft.editable}<button class="btn small danger" onmousedown={keep} onclick={() => draft.removeSelected()} data-remove>Remove {draft.count}</button>{/if}
		{:else if draft.editable}
			<button class="btn small" onmousedown={keep} disabled={index <= 0} onclick={() => draft.set('move a line', moveLine(draft.lines, index, index - 1))} aria-label="Move earlier">‹</button>
			<button class="btn small" onmousedown={keep} disabled={index >= draft.lines.length - 1} onclick={() => draft.set('move a line', moveLine(draft.lines, index, index + 1))} aria-label="Move later">›</button>
			<button class="btn small" onmousedown={keep} disabled={sameLine(line, fromClip)} onclick={reset} data-reset>Reset to clip</button>
			<button class="btn small danger" onmousedown={keep} onclick={() => draft.removeSelected()} data-remove>Remove</button>
		{/if}
		{#if !many}<a class="btn small" {href} data-open>Open video</a>{/if}
	</div>
	<div class="ends">
		{#each [['in', 'In', line.inS], ['out', 'Out', line.outS]] as const as [side, label, at] (side)}
			<div class="end" data-end={side}>
				<span class="label">{label}</span>
				<b class="mono" data-tc>{tc(at)}</b>
				{#if draft.editable && !many}
					{#each NUDGES as [text, by, unit] (text)}
						<button class="nudge mono" onmousedown={keep} onclick={() => nudge(side, by, unit)} data-nudge="{side}{by > 0 ? '+' : ''}{by}{unit}">{text}</button>
					{/each}
				{/if}
			</div>
		{/each}
	</div>
	{#if many}
		{#if status}<p class="status {status.tone}" data-status>{status.text}</p>{/if}
	{:else if draft.editable}
		<div class="tags">
			<TagChips {flow} clipId={line.clipId} tags={clip.tags} label={chip} />
			{#if status}<p class="status {status.tone}" data-status>{status.text}</p>{/if}
			<TagPalette {flow} {actions} live={flow.step.kind === 'idle'} />
		</div>
	{/if}
</div>

<style>
	.panel { display: grid; gap: 10px; padding: 10px 12px; border: 1px solid var(--line); border-top: 2px solid var(--clip); border-radius: var(--radius-sm); background: var(--surface); }
	.head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
	.n { color: var(--clip); font-weight: 700; }
	.name { font-size: 15px; }
	.spacer { flex: 1; }
	.count { font-size: 13px; color: var(--clip); font-weight: 600; }
	.head .btn { align-self: center; }
	.ends { display: flex; flex-wrap: wrap; gap: 8px 28px; }
	.end { display: flex; align-items: center; gap: 6px; font-size: 12px; }
	.label { width: 24px; color: var(--ink-soft); }
	.end b { min-width: 74px; font-size: 13px; }
	.nudge { height: 24px; padding: 0 7px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--raised); font-size: 11px; cursor: pointer; }
	.nudge:hover { border-color: var(--ink-faint); }
	.tags { display: grid; gap: 8px; max-width: 640px; }
	.status { font-size: 13px; color: var(--ink-soft); }
	.status.error { color: var(--danger); }
	.status.hint { color: var(--ink-faint); }
</style>
