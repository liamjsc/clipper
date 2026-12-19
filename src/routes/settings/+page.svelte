<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { browse } from '$lib/browse.svelte';
	import { formatGB } from '$lib/format';
	import { count } from '$lib/library';
	import { RELEASES_URL } from '$lib/updates';

	let { data, form } = $props();
	let checking = $state(false);

	const PARTS = [
		['raw', 'Originals', 'raw/'],
		['proxy', 'Proxies', 'proxy/'],
		['reels', 'Highlights', 'reels/'],
		['thumbs', 'Thumbnails', 'thumbs/'],
		['other', 'Everything else', '']
	] as const;
	const total = $derived(Object.values(data.storage).reduce((a, b) => a + b, 0));

	/** Rescan runs the Videos page's footage scan, which reconnects videos put back under raw/. */
	let rescanning = $state(false);
	let rescanned = $state(false);
	const rescan: SubmitFunction = () => {
		rescanning = true;
		rescanned = false;
		return async ({ update }) => {
			await update();
			rescanning = false;
			rescanned = true;
			setTimeout(() => (rescanned = false), 2000);
		};
	};

	function reveal(folder: string) {
		fetch('/api/reveal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ folder }) });
	}

	let clientId = $state('');
	let clientSecret = $state('');
	let replacing = $state(false);
	let saying = $state('');
	let failing = $state('');
	let working = $state(false);

	const problem = $derived(failing || page.url.searchParams.get('youtube_error') || '');

	/** Sends a YouTube request, then reloads the page's data. Returns the reply's JSON, or null after a failure it has shown. */
	async function youtube(path: string, method: string, body?: unknown) {
		saying = '';
		failing = '';
		if (page.url.searchParams.has('youtube_error')) replaceState('/settings#youtube', {});
		working = true;
		const res = await fetch(`/api/youtube/${path}`, {
			method,
			...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
		}).catch(() => null);
		working = false;
		if (!res?.ok) {
			failing = res ? ((await res.json().catch(() => null))?.message ?? `Failed (${res.status})`) : "Can't reach clipper's server.";
			return null;
		}
		await invalidateAll();
		return res.json();
	}

	async function saveClient(e: SubmitEvent) {
		e.preventDefault();
		if (!(await youtube('client', 'PUT', { clientId, clientSecret }))) return;
		clientId = '';
		clientSecret = '';
		replacing = false;
		saying = 'Saved. Now press Connect.';
	}

	async function disconnect() {
		const done = await youtube('disconnect', 'POST');
		if (done) saying = done.revoked ? 'Disconnected. Google no longer lets clipper upload.' : 'Disconnected here, but Google didn’t confirm. Remove clipper at myaccount.google.com/permissions.';
	}

	async function forget() {
		if (!confirm('Forget the client ID and secret? You’ll paste them again to reconnect.')) return;
		if (await youtube('client', 'DELETE')) saying = 'Forgot the client ID and secret.';
	}
</script>

<svelte:head><title>Settings · clipper</title></svelte:head>

<main class="page">
	<h1>Settings</h1>

	<section class="block">
		<h2>Library</h2>
		<p class="soft">clipper keeps everything it makes, and the videos you import, in one folder.</p>
		<div class="path-row">
			<span class="mono path" data-testid="library-path">{data.root}</span>
			<button class="btn small" onclick={() => reveal('root')}>Reveal in Finder</button>
			<button class="btn small" onclick={() => browse('useLibrary')}>Change</button>
		</div>
		{#if data.pinned}<p class="faint note">Set by <code>CLIPPER_LIBRARY</code>, so a change here lasts until clipper restarts.</p>{/if}
	</section>

	<section class="block" data-testid="storage">
		<div class="path-row">
			<h2 class="grow">Storage</h2>
			{#if rescanned}<span class="ok">Rescanned</span>{/if}
			<form method="POST" action="/?/rescan" use:enhance={rescan}>
				<button class="btn small" disabled={rescanning}>{rescanning ? 'Rescanning…' : 'Rescan'}</button>
			</form>
		</div>
		<table class="storage">
			<tbody>
				{#each PARTS as [key, label, folder] (key)}
					<tr data-part={key}>
						<th>{label} {#if folder}<span class="mono faint">{folder}</span>{/if}</th>
						<td class="mono">{formatGB(data.storage[key])}</td>
					</tr>
				{/each}
				<tr class="total"><th>Total</th><td class="mono">{formatGB(total)}</td></tr>
				<tr class="free"><th>Free on this disk</th><td class="mono">{formatGB(data.freeBytes)} <span class="faint">of {formatGB(data.diskBytes)}</span></td></tr>
			</tbody>
		</table>
		<p class="soft">
			The originals in raw/ are the big part, and clipper needs them only to render highlights and export clips. After you render, you can delete raw files
			and put them back later anywhere under raw/, and they reconnect. The editor and the Highlights player play the proxies, and a deleted proxy encodes
			again from its original.
		</p>
		{#if data.offline}<p class="soft" data-offline>{count(data.offline, 'video')} {data.offline === 1 ? 'is' : 'are'} not on this disk.</p>{/if}
	</section>

	<section class="block raw" data-testid="raw">
		<h2>Your videos</h2>
		<div class="path-row">
			<span class="mono path big">{data.raw}</span>
			<button class="btn small" onclick={() => reveal('raw')}>Reveal in Finder</button>
		</div>
		<ul class="rules">
			<li>Importing copies each video into this folder, so a camera’s card is safe to eject once it’s in.</li>
			<li>You can also move videos into this folder yourself with Finder, in subfolders too, one per night if you like. The Videos page picks them up the next time it opens.</li>
			<li>clipper reads the originals here to render highlights and export clips. After you render, you can delete them to free space and put them back later. See Storage.</li>
			<li>If you move a video to another place in this folder, clipper finds it there by its name the next time it scans. If you rename one, clipper sees a new video, and the old one shows as not on this disk.</li>
			<li>Deleting a video in clipper moves its file to the Trash.</li>
			<li>To back up everything, back up the whole library folder, <span class="mono">{data.root}</span>.</li>
		</ul>
	</section>

	<section class="block" data-testid="music">
		<h2>Music</h2>
		<div class="path-row">
			<span class="mono path">{data.music.path}</span>
			<button class="btn small" onclick={() => reveal('music')}>Reveal in Finder</button>
		</div>
		<p class="soft">Songs for highlights. Any .mp3, .m4a, .wav, or .aac file in this folder is a choice on the Highlights page, where <b>Add a song</b> copies one in. {data.music.songs === 1 ? '1 song' : `${data.music.songs} songs`} here now.</p>
		<p class="soft">Songs from a YouTube link download with yt-dlp, which clipper keeps in <span class="mono">{data.root}/tools</span> and updates when a change at YouTube breaks it.</p>
	</section>

	<section class="block" id="youtube" data-testid="youtube" data-state={data.youtube.kind}>
		<h2>YouTube</h2>
		{#if saying}<p class="ok">{saying}</p>{/if}
		{#if problem}<p class="err">{problem}</p>{/if}

		{#if data.youtube.kind === 'unavailable'}
			<p class="soft">
				clipper keeps the YouTube sign-in in its settings file, and this server has none, because <code>CLIPPER_LIBRARY</code> is set. Set
				<code>CLIPPER_SETTINGS</code> to a file as well.
			</p>
		{:else if data.youtube.kind === 'connected'}
			<div class="path-row">
				<span class="path">Connected as <b>{data.youtube.channel}</b></span>
				<button class="btn small" disabled={working} onclick={disconnect}>Disconnect</button>
			</div>
			<p class="soft">Upload a highlight from its row on the Highlights page.</p>
			<ul class="rules">
				<li>YouTube keeps uploads from an unverified Google Cloud project private until Google reviews the project. If a video comes back private, change it in YouTube Studio.</li>
				<li>While the consent screen is in Testing, Google ends the sign-in after 7 days. When an upload says so, press Connect again.</li>
				<li>The project’s daily quota of 10,000 units covers about six uploads a day.</li>
			</ul>
		{:else if data.youtube.kind === 'configured' && !replacing}
			<div class="path-row">
				<span class="path">The client ID and secret are saved.</span>
				<a class="btn primary small" href="/api/youtube/connect" data-sveltekit-reload>Connect</a>
				<button class="btn small" onclick={() => (replacing = true)}>Replace</button>
				<button class="btn small danger" disabled={working} onclick={forget}>Forget</button>
			</div>
			<p class="soft">Connect opens Google’s sign-in. Choose a Google account you added as a test user, and allow clipper to upload videos and see your channel.</p>
		{:else}
			<p class="soft">To upload highlights, connect your own Google account. Do this once on each Mac, in about ten minutes:</p>
			<ol class="steps">
				<li>In the <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">Google Cloud console</a>, create a project, such as “clipper”.</li>
				<li>Enable the <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">YouTube Data API v3</a> for it.</li>
				<li>
					Set up the <a href="https://console.cloud.google.com/apis/credentials/consent" target="_blank" rel="noreferrer">OAuth consent screen</a>: user type External,
					publishing status Testing. Add each Google account that will upload as a test user.
				</li>
				<li>In <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">Credentials</a>, create an OAuth client ID of type <b>Desktop app</b>.</li>
				<li>Paste its client ID and client secret here, press Save, then Connect.</li>
			</ol>
			<form class="client" onsubmit={saveClient}>
				<label class="stack">Client ID <input class="field mono" bind:value={clientId} autocomplete="off" spellcheck="false" required /></label>
				<label class="stack">Client secret <input class="field mono" type="password" bind:value={clientSecret} autocomplete="off" required /></label>
				<div class="path-row">
					<button class="btn primary small" disabled={working}>Save</button>
					{#if replacing}<button type="button" class="btn small" onclick={() => (replacing = false)}>Cancel</button>{/if}
				</div>
			</form>
			<p class="faint note">clipper keeps them in its settings file on this Mac and never shows them again. The daily quota of 10,000 units covers about six uploads a day.</p>
		{/if}
	</section>

	<section class="block">
		<h2>What clipper makes</h2>
		<ul class="folders">
			{#each data.folders as f (f.key)}
				<li data-folder={f.key}>
					<span class="mono path">{f.path}</span>
					<span class="soft what">{f.what}</span>
					<button class="btn small" onclick={() => reveal(f.key)}>Reveal in Finder</button>
				</li>
			{/each}
			<li>
				<span class="mono path">{data.database}</span>
				<span class="soft what">Sessions, clips, tags, and players.</span>
			</li>
		</ul>
	</section>

	<section class="block" data-testid="updates">
		<h2>Updates</h2>
		<form
			class="path-row"
			method="POST"
			action="?/updates"
			use:enhance={() => {
				checking = true;
				return async ({ update }) => {
					await update({ reset: false });
					checking = false;
				};
			}}
		>
			<span class="path">This is clipper <b class="mono" data-testid="version">{data.version}</b>.</span>
			<button class="btn small" disabled={checking}>{checking ? 'Checking…' : 'Check for updates'}</button>
		</form>
		{#if form?.update.kind === 'current'}
			<p class="ok" data-testid="update">This is the newest version.</p>
		{:else if form?.update.kind === 'newer'}
			<p class="soft" data-testid="update">
				clipper {form.update.version} is out. <a class="link" href={form.update.download}>Download it</a>, then install it the same way as before.
			</p>
		{:else if form?.update.kind === 'failed'}
			<p class="err" data-testid="update">{form.update.reason} <a class="link" href={RELEASES_URL}>See every version on GitHub</a>.</p>
		{/if}
	</section>
</main>

<style>
	.page { max-width: 900px; margin: 0 auto; padding: 24px 16px 64px; display: grid; gap: 18px; }
	h1 { font-size: 24px; }
	h2 { font-size: 15px; }
	.block { display: grid; gap: 10px; padding: 16px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
	.raw { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 6%, var(--surface)); }
	.path-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
	.path { overflow-wrap: anywhere; }
	.path.big { font-size: 17px; color: var(--ink); }
	.path-row .path { flex: 1; min-width: 0; }
	.note { font-size: 12px; }
	.grow { flex: 1; }
	.storage { width: 100%; max-width: 420px; border-collapse: collapse; font-size: 13px; }
	.storage th { padding: 5px 0; font-weight: 400; text-align: left; color: var(--ink-soft); }
	.storage td { padding: 5px 0; text-align: right; color: var(--ink); white-space: nowrap; }
	.storage tr { border-bottom: 1px solid var(--line); }
	.storage .total th, .storage .total td { font-weight: 600; color: var(--ink); }
	.storage .free { border-bottom: none; }
	.rules { display: grid; gap: 6px; padding-left: 18px; list-style: disc; font-size: 14px; }
	.folders { display: grid; border-top: 1px solid var(--line); }
	.folders li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; padding: 10px 0; border-bottom: 1px solid var(--line); align-items: center; }
	.folders .path { font-size: 13px; }
	.folders .what { grid-column: 1; font-size: 12px; }
	.folders .btn { grid-row: 1 / span 2; grid-column: 2; }
	.steps { display: grid; gap: 6px; padding-left: 20px; list-style: decimal; font-size: 14px; }
	.steps a { color: var(--accent); }
	.client { display: grid; gap: 8px; }
	.ok { color: var(--ok); font-size: 13px; }
	.err { color: var(--danger); font-size: 13px; }
	.link { color: var(--accent); }
</style>
