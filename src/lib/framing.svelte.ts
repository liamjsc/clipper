import type { Crop } from './crop.ts';

/**
 * What Copy framing took, for Paste framing to put on lines and clips: a crop, or the full frame.
 * Empty until the first copy. It lasts as long as the window, so a framing copied on Highlights
 * pastes in the editor.
 */
class FramingClipboard {
	copied = $state.raw<{ crop: Crop | null } | null>(null);
}

export const framingClipboard = new FramingClipboard();
