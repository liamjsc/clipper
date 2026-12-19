import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The ffmpeg and ffprobe the app bundles: FFmpeg 9.1 for both architectures, Martin Riedl's
 * arm64 build and evermeet's x64 build, each a zip holding one static binary. Each has libx264,
 * h264_videotoolbox, and drawtext, and passes scripts/verify-reel-sync.mjs, verify-reel-music.mjs,
 * and verify-reel-crop.mjs. The ffmpeg-static npm builds don't: its arm64 ffmpeg 6.0 put a reel's
 * audio 50 ms early, and its x64 ffmpeg 6.1.1 has no drawtext.
 */
const RIEDL = 'https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1';
const EVERMEET = 'https://evermeet.cx/ffmpeg';
const LICENSE = ['https://raw.githubusercontent.com/FFmpeg/FFmpeg/n9.1/LICENSE.md', 'e6dc72d5665a1ebd6dcc841de59278dad4ca77ecc47b03f1064a55c3e9ea8bb8'];
const FILES = {
	arm64: {
		ffmpeg: [`${RIEDL}/ffmpeg.zip`, 'bc18dd239c4e699e080f0d92d3707004a160da54e12f8d4946e4145080143d40'],
		ffprobe: [`${RIEDL}/ffprobe.zip`, '9f0f5582b5d59c26279309b71fa8d7e2cec23910a2dfb0212e6724f2e18a521d'],
		LICENSE
	},
	x64: {
		ffmpeg: [`${EVERMEET}/ffmpeg-9.1.zip`, '1e3026f19f8b8d67c5fa0987aa3bac376d45c7b0e0485dc22515fc011546f8c2'],
		ffprobe: [`${EVERMEET}/ffprobe-9.1.zip`, '272759075855b9d34a37b60dfef2274f599f12fe97735019aa5c763a2bf89e75'],
		LICENSE
	}
};

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const binDir = join(dirname(fileURLToPath(import.meta.url)), 'bin');
const archs = process.argv.length > 2 ? process.argv.slice(2) : [process.arch];

/** The one file named `name` inside a zip. */
function unzip(zip, name) {
	const dir = mkdtempSync(join(tmpdir(), 'clipper-ffmpeg-'));
	try {
		writeFileSync(join(dir, 'download.zip'), zip);
		return execFileSync('unzip', ['-p', join(dir, 'download.zip'), name], { maxBuffer: 1 << 30 });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

for (const arch of archs) {
	const files = FILES[arch];
	if (!files) throw new Error(`No ffmpeg build for ${arch}. Choose from ${Object.keys(FILES).join(', ')}.`);
	mkdirSync(join(binDir, arch), { recursive: true });
	for (const [name, [url, hash]] of Object.entries(files)) {
		const out = join(binDir, arch, name);
		if (existsSync(out) && sha256(readFileSync(out)) === hash) continue;
		const res = await fetch(url);
		if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
		const download = Buffer.from(await res.arrayBuffer());
		const bytes = url.endsWith('.zip') ? unzip(download, name) : download;
		if (sha256(bytes) !== hash) throw new Error(`${url}: ${name} has SHA-256 ${sha256(bytes)}, expected ${hash}`);
		writeFileSync(`${out}.part`, bytes, { mode: name === 'LICENSE' ? 0o644 : 0o755 });
		renameSync(`${out}.part`, out);
		console.log(`fetched ${arch}/${name}`);
	}
}
