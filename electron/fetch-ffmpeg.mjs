import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

/**
 * The ffmpeg and ffprobe the app bundles, from the release the `ffmpeg-static` npm package installs
 * from. That package fetches only the machine's own architecture, and `ffprobe-static`'s arm64
 * binary is x86_64, so this script fetches both builds for each architecture into `electron/bin/`.
 */
const RELEASE = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1';
const FILES = {
	arm64: {
		ffmpeg: ['ffmpeg-darwin-arm64.gz', 'a90e3db6a3fd35f6074b013f948b1aa45b31c6375489d39e572bea3f18336584'],
		ffprobe: ['ffprobe-darwin-arm64.gz', 'bb2db6f5d8cef919da12fbf592119a987202a8c060a886f3cab091f9cab90b64'],
		LICENSE: ['darwin-arm64.LICENSE', 'cb48bf09a11f5fb576cddb0431c8f5ed0a60157a9ec942adffc13907cbe083f2']
	},
	x64: {
		ffmpeg: ['ffmpeg-darwin-x64.gz', 'ebdddc936f61e14049a2d4b549a412b8a40deeff6540e58a9f2a2da9e6b18894'],
		ffprobe: ['ffprobe-darwin-x64.gz', 'fa3add0ce901f7241abe0dfc0155d958fc834aca3f8ce61f87cc712ae669c1e0'],
		LICENSE: ['darwin-x64.LICENSE', '2e1d16c72fd74e12063776371da757322f8b77589386532f4fd8634bde7de1af']
	}
};

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const binDir = join(dirname(fileURLToPath(import.meta.url)), 'bin');
const archs = process.argv.length > 2 ? process.argv.slice(2) : [process.arch];

for (const arch of archs) {
	const files = FILES[arch];
	if (!files) throw new Error(`No ffmpeg build for ${arch}. Choose from ${Object.keys(FILES).join(', ')}.`);
	mkdirSync(join(binDir, arch), { recursive: true });
	for (const [name, [asset, hash]] of Object.entries(files)) {
		const out = join(binDir, arch, name);
		if (existsSync(out) && sha256(readFileSync(out)) === hash) continue;
		const res = await fetch(`${RELEASE}/${asset}`);
		if (!res.ok) throw new Error(`${asset}: HTTP ${res.status}`);
		const download = Buffer.from(await res.arrayBuffer());
		const bytes = asset.endsWith('.gz') ? gunzipSync(download) : download;
		if (sha256(bytes) !== hash) throw new Error(`${asset}: SHA-256 is ${sha256(bytes)}, expected ${hash}`);
		writeFileSync(`${out}.part`, bytes, { mode: name === 'LICENSE' ? 0o644 : 0o755 });
		renameSync(`${out}.part`, out);
		console.log(`fetched ${arch}/${name}`);
	}
}
