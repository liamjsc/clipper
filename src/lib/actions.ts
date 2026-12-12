import { RESERVED_KEYS } from './domain.ts';

export type ActionRow = { id: number; key: string; label: string };

/**
 * An action's key and label from a form, or the reason they can't be saved. `others` are the
 * other actions, whose keys are taken.
 */
export function parseAction(
	raw: { key?: unknown; label?: unknown },
	others: readonly ActionRow[]
): { key: string; label: string } | { error: string } {
	const key = String(raw.key ?? '').trim().toLowerCase();
	const label = String(raw.label ?? '').trim();
	if (!label) return { error: 'An action needs a name.' };
	if (!/^[a-z]$/.test(key)) return { error: 'An action key is one letter, A to Z.' };
	const reserved = RESERVED_KEYS[key];
	if (reserved) return { error: `${key.toUpperCase()} is ${reserved} in the editor.` };
	const holder = others.find((a) => a.key === key);
	if (holder) return { error: `${key.toUpperCase()} is already ${holder.label}.` };
	return { key, label };
}
