/** The audio files the music folder offers, by extension, with the type each streams as. */
export const MUSIC_TYPES: Readonly<Record<string, string>> = {
	'.mp3': 'audio/mpeg',
	'.m4a': 'audio/mp4',
	'.wav': 'audio/wav',
	'.aac': 'audio/aac'
};

const extension = (name: string) => name.slice(name.lastIndexOf('.')).toLowerCase();

/** True for a plain file name in the music folder with an extension it offers. No paths, no hidden files. */
export function isMusicFile(name: string): boolean {
	return name.length > 0 && !/[/\\]/.test(name) && !name.startsWith('.') && name.lastIndexOf('.') > 0 && extension(name) in MUSIC_TYPES;
}

/** The type a song streams as. */
export function musicType(name: string): string {
	return MUSIC_TYPES[extension(name)] ?? 'application/octet-stream';
}

/** The songs in a folder listing, sorted by name whatever the case. */
export function songs(names: readonly string[]): string[] {
	return names.filter(isMusicFile).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}
