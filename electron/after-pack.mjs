import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

/**
 * Signing signs Contents/MacOS/clipper before the helpers beside it, and codesign refuses a main
 * executable whose helpers are unsigned. arm64 builds come linker-signed, x64 builds don't, so
 * both get an ad-hoc signature here first. `mac.binaries` signs them again with the app's identity.
 */
export default function afterPack({ appOutDir, packager }) {
	const macos = join(appOutDir, `${packager.appInfo.productFilename}.app`, 'Contents', 'MacOS');
	for (const tool of ['ffmpeg', 'ffprobe']) execFileSync('codesign', ['--sign', '-', '--force', join(macos, tool)]);
}
