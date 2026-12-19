import { RESERVED_KEYS } from './domain.ts';
import { PAD_MAX_S } from './reels.ts';

/** An action. A padding is null on a side where clips tagged with it take the reel's padding. */
export type ActionRow = { id: number; key: string; label: string; padBeforeS: number | null; padAfterS: number | null };

/** Seconds from a form field: null when blank, undefined when out of range. */
function padding(v: unknown): number | null | undefined {
	const text = String(v ?? '').trim();
	if (!text) return null;
	const s = Number(text);
	return s >= 0 && s <= PAD_MAX_S ? s : undefined;
}

/**
 * An action's key, label, and reel padding from a form, or the reason they can't be saved.
 * `others` are the other actions, whose keys are taken.
 */
export function parseAction(
	raw: { key?: unknown; label?: unknown; padBeforeS?: unknown; padAfterS?: unknown },
	others: readonly Pick<ActionRow, 'key' | 'label'>[]
): Omit<ActionRow, 'id'> | { error: string } {
	const key = String(raw.key ?? '').trim().toLowerCase();
	const label = String(raw.label ?? '').trim();
	if (!label) return { error: 'An action needs a name.' };
	if (!/^[a-z]$/.test(key)) return { error: 'An action key is one letter, A to Z.' };
	const reserved = RESERVED_KEYS[key];
	if (reserved) return { error: `${key.toUpperCase()} is ${reserved} in the editor.` };
	const holder = others.find((a) => a.key === key);
	if (holder) return { error: `${key.toUpperCase()} is already ${holder.label}.` };
	const padBeforeS = padding(raw.padBeforeS);
	const padAfterS = padding(raw.padAfterS);
	if (padBeforeS === undefined || padAfterS === undefined) return { error: `Highlight padding is 0 to ${PAD_MAX_S} seconds, or blank for the highlight's.` };
	return { key, label, padBeforeS, padAfterS };
}
