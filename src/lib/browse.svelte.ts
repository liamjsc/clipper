import { applyAction, deserialize } from '$app/forms';
import { invalidateAll } from '$app/navigation';

/** What the folder browser is choosing, for each Library action that takes a path from it. */
export const BROWSE = {
	useLibrary: {
		mode: 'folder',
		title: 'Choose the library folder',
		hint: 'clipper keeps its database, proxies, and exports here. Your footage can live anywhere.'
	},
	addFolder: {
		mode: 'folder',
		title: 'Add a footage folder',
		hint: 'clipper reads the videos in this folder and its subfolders, in place, and never changes them.'
	},
	addFile: {
		mode: 'file',
		title: 'Add a video file',
		hint: 'clipper reads the file where it is and never changes it.'
	}
} as const;
export type BrowseAction = keyof typeof BROWSE;

let open = $state<BrowseAction | null>(null);

/** Opens the folder browser for `action`. `BrowseHost` in the layout shows it. */
export function browse(action: BrowseAction): void {
	open = action;
}

export function browsing(): BrowseAction | null {
	return open;
}

export function closeBrowser(): void {
	open = null;
}

/** Runs one of the Library's form actions (`src/routes/+page.server.ts`) from any page. Throws the action's error message. */
export async function act(action: string, fields: Record<string, string>): Promise<void> {
	const body = new FormData();
	for (const [key, value] of Object.entries(fields)) body.set(key, value);
	const res = await fetch(`/?/${action}`, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
	const result = deserialize(await res.text());
	if (result.type === 'failure') throw new Error(String(result.data?.error ?? 'That didn’t work.'));
	if (result.type === 'error') throw new Error(result.error?.message ?? 'That didn’t work.');
	await invalidateAll();
	await applyAction(result);
}
