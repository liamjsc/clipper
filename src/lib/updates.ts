/** Every version of the Mac app, with its dmgs. */
export const RELEASES_URL = 'https://github.com/liamjsc/clipper/releases';

/** GitHub's newest release. It answers 404 to anyone who can't see the repository. */
export const LATEST_RELEASE_API = 'https://api.github.com/repos/liamjsc/clipper/releases/latest';

/** What Check for updates found. `download` is this Mac's dmg, or the release's page when it has none. */
export type UpdateCheck =
	| { kind: 'current'; version: string }
	| { kind: 'newer'; version: string; download: string }
	| { kind: 'failed'; reason: string };

const parts = (version: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim())?.slice(1).map(Number) ?? null;

/** True when `latest` is a later `x.y.z` than `current`. */
export function isNewer(latest: string, current: string): boolean {
	const a = parts(latest);
	const b = parts(current);
	if (!a || !b) return false;
	const i = a.findIndex((n, k) => n !== b[k]);
	return i >= 0 && a[i] > b[i];
}

/** Compares GitHub's latest-release reply with the running version, and picks the dmg for `arch`. */
export function updateCheck(reply: unknown, current: string, arch: string): UpdateCheck {
	const release = (reply ?? {}) as { tag_name?: unknown; html_url?: unknown; assets?: unknown };
	const version = typeof release.tag_name === 'string' ? release.tag_name.replace(/^v/, '') : '';
	if (!parts(version)) return { kind: 'failed', reason: 'GitHub’s newest release has no version number.' };
	if (!isNewer(version, current)) return { kind: 'current', version: current };
	const assets = Array.isArray(release.assets) ? (release.assets as { name?: unknown; browser_download_url?: unknown }[]) : [];
	const dmg = assets.find((a) => a.name === `clipper-${version}-${arch}.dmg`)?.browser_download_url;
	const page = typeof release.html_url === 'string' ? release.html_url : RELEASES_URL;
	return { kind: 'newer', version, download: typeof dmg === 'string' ? dmg : page };
}
