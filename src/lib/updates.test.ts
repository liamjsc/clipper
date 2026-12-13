import { describe, expect, it } from 'vitest';
import { isNewer, RELEASES_URL, updateCheck } from './updates';

const release = (tag: string, names: string[] = []) => ({
	tag_name: tag,
	html_url: `https://github.com/liamjsc/clipper/releases/tag/${tag}`,
	assets: names.map((name) => ({ name, browser_download_url: `https://github.com/liamjsc/clipper/releases/download/${tag}/${name}` }))
});

describe('isNewer', () => {
	it('compares each number in turn', () => {
		expect(isNewer('0.2.0', '0.1.9')).toBe(true);
		expect(isNewer('0.10.0', '0.9.0')).toBe(true);
		expect(isNewer('1.0.0', '0.99.99')).toBe(true);
		expect(isNewer('0.1.0', '0.1.0')).toBe(false);
		expect(isNewer('0.1.0', '0.2.0')).toBe(false);
	});

	it('takes a leading v and refuses anything else', () => {
		expect(isNewer('v0.2.0', '0.1.0')).toBe(true);
		expect(isNewer('0.2', '0.1.0')).toBe(false);
		expect(isNewer('0.2.0-beta', '0.1.0')).toBe(false);
	});
});

describe('updateCheck', () => {
	it('links the dmg for this Mac when a newer version is out', () => {
		const reply = release('v0.2.0', ['clipper-0.2.0-arm64.dmg', 'clipper-0.2.0-x64.dmg']);
		expect(updateCheck(reply, '0.1.0', 'x64')).toEqual({
			kind: 'newer',
			version: '0.2.0',
			download: 'https://github.com/liamjsc/clipper/releases/download/v0.2.0/clipper-0.2.0-x64.dmg'
		});
	});

	it('links the release page when it has no dmg for this Mac', () => {
		expect(updateCheck(release('v0.2.0', ['clipper-0.2.0-arm64.dmg']), '0.1.0', 'x64')).toEqual({
			kind: 'newer',
			version: '0.2.0',
			download: 'https://github.com/liamjsc/clipper/releases/tag/v0.2.0'
		});
		expect(updateCheck({ tag_name: 'v0.2.0' }, '0.1.0', 'arm64')).toMatchObject({ download: RELEASES_URL });
	});

	it('says current for the same version or an older release', () => {
		expect(updateCheck(release('v0.1.0'), '0.1.0', 'arm64')).toEqual({ kind: 'current', version: '0.1.0' });
		expect(updateCheck(release('v0.1.0'), '0.2.0', 'arm64')).toEqual({ kind: 'current', version: '0.2.0' });
	});

	it('fails on a reply with no version', () => {
		expect(updateCheck({ message: 'Not Found' }, '0.1.0', 'arm64').kind).toBe('failed');
		expect(updateCheck(null, '0.1.0', 'arm64').kind).toBe('failed');
	});
});
