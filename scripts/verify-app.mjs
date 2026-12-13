#!/usr/bin/env node
// Checks the Mac app end to end in its own window, launched the way Finder launches it.
//   node scripts/verify-app.mjs <clipper.app | repo dir> <scratch library> <video> [<second video>] [--out dir]
// A repo dir runs `electron .` there (build first with `npm run app` or `vite build`). The app runs
// with CLIPPER_LIBRARY and CLIPPER_SETTINGS in the scratch library, so it never opens the user's.
// It drops <video> on the Import page, waits for its proxy, steps and scrubs it in the editor,
// marks a clip, renders a reel of it, and presses Reveal in Finder. With a second video it drops
// that one, closes the window while its proxy encodes, and checks that no ffmpeg is left running.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { createServer } from 'node:net';
import { basename, join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const argv = process.argv.slice(2);
const out = argv.includes('--out') ? argv.splice(argv.indexOf('--out'), 2)[1] : '/tmp/clipper';
const [target, library, video, second] = argv.map((a) => resolve(a));
if (!target || !library || !video) {
	console.error('usage: verify-app.mjs <clipper.app | repo dir> <scratch library> <video> [<second video>] [--out dir]');
	process.exit(2);
}
mkdirSync(out, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, label) => {
	console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
	if (!ok) failures++;
	return ok;
};
async function until(what, fn, ms) {
	const end = Date.now() + ms;
	for (;;) {
		const v = await fn().catch(() => undefined);
		if (v) return v;
		if (Date.now() > end) throw new Error(`timed out after ${ms / 1000} s waiting for ${what}`);
		await sleep(250);
	}
}
const freePort = () =>
	new Promise((done) => {
		const s = createServer().listen(0, '127.0.0.1', () => {
			const { port } = s.address();
			s.close(() => done(port));
		});
	});
const sh = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' });
const listenerPid = (port) => Number(sh('lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN']).trim().split('\n')[0]);
const processes = () =>
	sh('ps', ['-axo', 'pid=,ppid=,comm=']).trim().split('\n').map((line) => {
		const [pid, ppid, ...comm] = line.trim().split(/\s+/);
		return { pid: Number(pid), ppid: Number(ppid), comm: comm.join(' ') };
	});
// Window owners and ids need no permission. Their titles would need Screen Recording. The list
// runs front to back.
const listWindows = `ObjC.import('CoreGraphics');
JSON.stringify(ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0)))
	.filter((w) => w.kCGWindowLayer === 0).map((w) => [w.kCGWindowOwnerName, w.kCGWindowNumber]))`;
const windows = () => JSON.parse(sh('osascript', ['-l', 'JavaScript', '-e', listWindows]));
const finderWindows = () => new Set(windows().filter(([owner]) => owner === 'Finder').map(([, id]) => id));

const packaged = target.endsWith('.app');
const bundle = packaged ? target : join(target, 'node_modules/electron/dist/Electron.app');
const bin = packaged ? join(target, 'Contents/MacOS') : join(target, 'electron/bin', process.arch);
const debugPort = await freePort();
const env = [`CLIPPER_LIBRARY=${library}`, `CLIPPER_SETTINGS=${join(library, 'settings.json')}`].flatMap((e) => ['--env', e]);
// `open` passes its own environment on, and a host that is itself Electron may set this.
const { ELECTRON_RUN_AS_NODE, ...openEnv } = process.env;
execFileSync('open', ['-n', '-a', bundle, ...env, '--args', ...(packaged ? [] : [target]), `--remote-debugging-port=${debugPort}`], { env: openEnv });

const browser = await until('the debugging port', () => chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`), 30000);
const page = await until('the window', async () => browser.contexts()[0]?.pages().find((p) => p.url().startsWith('http://127.0.0.1')), 30000);
const origin = new URL(page.url()).origin;
const appPid = listenerPid(debugPort);
const shot = (name) => page.screenshot({ path: join(out, `mac-${name}.png`) });
const api = (path) => page.evaluate((p) => fetch(p).then((r) => r.json()), path);

await until('the Videos page', async () => (await page.title()) === 'Videos · clipper', 30000);
check(true, `window opened on ${origin} (Videos · clipper)`);
check(listenerPid(new URL(origin).port) === appPid, `the server runs inside the app's main process (pid ${appPid})`);
const [width, height, screenWidth, screenHeight] = await page.evaluate(() => [outerWidth, outerHeight, screen.availWidth, screen.availHeight]);
const fits = (size, planned, min, room) => size <= planned && (size >= min || size >= room - 2);
check(fits(width, 1440, 1100, screenWidth) && fits(height, 900, 700, screenHeight), `window is ${width}x${height} on a ${screenWidth}x${screenHeight} screen`);
await shot('videos');

async function drop(path) {
	const cdp = await page.context().newCDPSession(page);
	const box = await page.evaluate(() => [innerWidth / 2, innerHeight / 2]);
	const data = { items: [], files: [path], dragOperationsMask: 1 };
	for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: box[0], y: box[1], data });
	await cdp.detach();
}

await page.goto(`${origin}/settings`);
await drop(video);
await sleep(1000);
check(page.url() === `${origin}/settings`, 'a file dropped on a page without a drop zone leaves the window on that page');

await page.goto(`${origin}/import`);
const before = new Set((await api('/api/jobs')).sources.map((s) => s.id));
await drop(video);
const added = page.locator('[data-testid=uploads] .ok a');
await until('the drop to import', () => added.isVisible(), 120000);
const sessionId = Number((await added.getAttribute('href')).split('/').at(-1));
check(true, `dropped ${basename(video)} on the Import page and it was added to session ${sessionId}`);
await shot('import');

const sourceId = await until('the new source', async () => (await api('/api/jobs')).sources.find((s) => !before.has(s.id))?.id, 10000);
const ffmpeg = await until('a proxy encode', async () => processes().find((p) => p.ppid === appPid && p.comm.endsWith('/ffmpeg')), 30000);
check(realpathSync(ffmpeg.comm) === realpathSync(join(bin, 'ffmpeg')), `the proxy encode runs the bundled ${ffmpeg.comm}`);
await until('the proxy', async () => (await api('/api/jobs')).sources.find((s) => s.id === sourceId)?.proxyStatus === 'ready', 300000);
check(true, 'the proxy is ready');

await page.goto(`${origin}/videos/${basename(video)}`);
await until('the video', () => page.evaluate(() => document.querySelector('video')?.readyState >= 2), 20000);
await page.locator('body').click({ position: { x: 5, y: 5 } });
for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
const stepped = await until('frame 10', async () => /frame 10 /.test(await page.locator('[data-testid=frame]').textContent()), 5000).catch(() => false);
check(stepped, `→ ten times shows ${await page.locator('[data-testid=frame]').textContent()}`);
const strip = await page.locator('.timeline').boundingBox();
await page.evaluate(() => {
	const m = (window.__seeks = { n: 0 });
	document.querySelector('video').addEventListener('seeked', () => m.n++);
});
await page.mouse.move(strip.x + strip.width * 0.2, strip.y + strip.height / 2);
await page.mouse.down();
for (let i = 1; i <= 40; i++) {
	await page.mouse.move(strip.x + strip.width * (0.2 + i * 0.01), strip.y + strip.height / 2);
	await sleep(16);
}
await page.mouse.up();
await sleep(500);
const scrubbed = await page.evaluate(() => [window.__seeks.n, document.querySelector('[data-testid=frame]').textContent]);
check(scrubbed[0] >= 10, `dragging the timeline seeked ${scrubbed[0]} times, now ${scrubbed[1]}`);

const clipsBefore = await page.locator('[data-testid=clip-name]').count();
await page.keyboard.press('i');
for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowRight');
await page.keyboard.press('o');
await page.keyboard.press('Enter');
await until('the new clip', async () => (await page.locator('[data-testid=clip-name]').count()) === clipsBefore + 1, 10000);
check(true, 'I, two seconds, O, Enter saved a clip');
await shot('editor');

await page.goto(`${origin}/highlights?session=${sessionId}`);
const reelsBefore = new Set((await api('/api/reels')).map((r) => r.id));
await page.getByRole('button', { name: 'Render', exact: true }).click();
const reel = await until(
	'the reel',
	async () => (await api('/api/reels')).find((r) => !reelsBefore.has(r.id) && (r.status === 'ready' || r.status === 'failed')),
	300000
);
check(reel.status === 'ready', `reel ${reel.id} rendered: ${reel.status}${reel.error ? `, ${reel.error}` : ''}`);
if (reel.path && existsSync(reel.path)) {
	const probe = JSON.parse(sh(join(bin, 'ffprobe'), ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height:format=duration', '-of', 'json', reel.path]));
	const kinds = probe.streams.map((s) => `${s.codec_type} ${s.codec_name}${s.width ? ` ${s.width}x${s.height}` : ''}`).join(', ');
	check(probe.streams.length === 2, `${basename(reel.path)} is ${Number(probe.format.duration).toFixed(2)} s: ${kinds}`);
}
await page.waitForTimeout(500);
await shot('highlights');

await page.goto(`${origin}/settings`);
const finderBefore = finderWindows();
const [reveal] = await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/reveal')), page.getByRole('button', { name: 'Reveal in Finder' }).first().click()]);
check(reveal.status() === 204, `Reveal in Finder answered ${reveal.status()}`);
// A folder Finder already shows comes to the front instead of opening again.
const opened = await until('a Finder window', async () => {
	const now = windows();
	return now[0]?.[0] === 'Finder' || now.some(([owner, id]) => owner === 'Finder' && !finderBefore.has(id));
}, 10000).catch(() => false);
check(opened, 'Finder opened the folder or brought it to the front');
await shot('settings');

if (second) {
	await page.goto(`${origin}/import`);
	await drop(second);
	await until('the second drop to import', async () => (await added.count()) > 0 && (await added.last().isVisible()), 120000);
	const encoding = await until('the second proxy encode', async () => processes().find((p) => p.ppid === appPid && p.comm.endsWith('/ffmpeg')), 30000);
	await page.evaluate(() => window.close()).catch(() => {});
	const gone = await until('the app to quit', async () => !processes().some((p) => p.pid === appPid), 15000).catch(() => false);
	check(gone, 'closing the window quits the app');
	await sleep(500);
	check(!processes().some((p) => p.pid === encoding.pid), `the running ffmpeg (pid ${encoding.pid}) stopped with the app`);
} else {
	await page.evaluate(() => window.close()).catch(() => {});
	check(await until('the app to quit', async () => !processes().some((p) => p.pid === appPid), 15000).catch(() => false), 'closing the window quits the app');
}
await browser.close().catch(() => {});

console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
