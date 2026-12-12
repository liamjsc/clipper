#!/usr/bin/env node
// Measures the scrubber in real Chrome (headless, the installed Google Chrome).
//   node scripts/verify-scrub.mjs <scrubber url> [--barcode] [--out dir]
// Drags the playhead across the whole file at display rate and reports playhead (UI) updates per
// second, video frames presented per second, and seek latency. With --barcode (footage from
// scripts/make-test-footage.sh) it also steps frames with the arrow keys and reads the frame-number
// barcode off the picture to prove each step lands on the next frame and matches the readout.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const argv = process.argv.slice(2);
const url = argv.find((a) => a.startsWith('http'));
const barcode = argv.includes('--barcode');
const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : '/tmp/clipper';
if (!url) {
	console.error('usage: verify-scrub.mjs <scrubber url> [--barcode] [--out dir]');
	process.exit(2);
}
mkdirSync(out, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, p) => {
	const s = [...xs].sort((a, b) => a - b);
	return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : NaN;
};
let failures = 0;
const check = (ok, label) => {
	console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
	if (!ok) failures++;
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: 20000 });
const tag = new URL(url).pathname.split('/').at(-1);

await page.evaluate(() => {
	const v = document.querySelector('video');
	const playhead = document.querySelector('.playhead');
	const tc = document.querySelector('[data-testid="timecode"]');
	const m = (window.__m = { presented: [], seeks: [], ui: [], tc: [], raf: [], input: [], seekStart: 0 });
	window.addEventListener('pointermove', (e) => m.input.push(e.timeStamp), { capture: true });
	const onFrame = (now, meta) => {
		m.presented.push(now);
		v.requestVideoFrameCallback(onFrame);
	};
	v.requestVideoFrameCallback(onFrame);
	v.addEventListener('seeking', () => (m.seekStart = performance.now()));
	v.addEventListener('seeked', () => m.seeks.push(performance.now() - m.seekStart));
	let head = playhead.style.transform;
	let text = tc.textContent;
	const tick = (now) => {
		m.raf.push(now);
		if (playhead.style.transform !== head) {
			head = playhead.style.transform;
			m.ui.push(now);
		}
		if (tc.textContent !== text) {
			text = tc.textContent;
			m.tc.push(now);
		}
		requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
	window.__reset = () => Object.assign(m, { presented: [], seeks: [], ui: [], tc: [], raf: [], input: [] });
	window.__frameInfo = () => {
		const c = document.createElement('canvas');
		c.width = v.videoWidth;
		c.height = v.videoHeight;
		const ctx = c.getContext('2d', { willReadFrequently: true });
		ctx.drawImage(v, 0, 0);
		const sx = c.width / 1920;
		const sy = c.height / 1080;
		let n = 0;
		for (let i = 0; i < 16; i++) {
			const d = ctx.getImageData(Math.round((44 + i * 44) * sx) - 2, Math.round(1016 * sy) - 2, 5, 5).data;
			let lum = 0;
			for (let k = 0; k < d.length; k += 4) lum += (d[k] + d[k + 1] + d[k + 2]) / 3;
			n = n * 2 + (lum / 25 > 128 ? 1 : 0);
		}
		const all = ctx.getImageData(0, 0, c.width, c.height).data;
		let hash = 0;
		for (let k = 0; k < all.length; k += 997) hash = (hash * 31 + all[k]) | 0;
		const readout = Number(document.querySelector('[data-testid="frame"]').textContent.match(/frame (\d+)/)[1]);
		return { barcode: n, hash, readout, seeking: v.seeking };
	};
});

async function settle() {
	let last = null;
	for (let i = 0; i < 100; i++) {
		await sleep(25);
		const info = await page.evaluate(() => window.__frameInfo());
		if (!info.seeking && last && last.hash === info.hash && last.readout === info.readout) return info;
		last = info;
	}
	throw new Error('picture never settled');
}

function summarize(label, m, t0, t1) {
	const secs = (t1 - t0) / 1000;
	const inWin = (xs) => xs.filter((t) => t >= t0 && t <= t1);
	const ui = inWin(m.ui);
	const gaps = (xs) => xs.slice(1).map((t, i) => t - xs[i]);
	const worst = (xs) => {
		const rates = [];
		for (let w = t0; w + 500 <= t1; w += 100) rates.push(xs.filter((t) => t >= w && t < w + 500).length * 2);
		return Math.min(...rates);
	};
	const raf = inWin(m.raf);
	const input = inWin(m.input);
	const stats = {
		seconds: +secs.toFixed(2),
		displayHz: +(raf.length / secs).toFixed(1),
		longFrames: gaps(raf).filter((g) => g > 25).length,
		inputHz: +(input.length / secs).toFixed(1),
		uiFps: +(ui.length / secs).toFixed(1),
		uiFpsWorst500ms: worst(ui),
		uiMaxGapMs: +Math.max(...gaps(ui)).toFixed(1),
		uiMaxGapAtMs: Math.round(ui[gaps(ui).indexOf(Math.max(...gaps(ui)))] - t0),
		inputMaxGapMs: +Math.max(...gaps(input)).toFixed(1),
		frameMaxGapMs: +Math.max(...gaps(raf)).toFixed(1),
		videoFramesPerSec: +(inWin(m.presented).length / secs).toFixed(1),
		timecodeUpdatesPerSec: +(inWin(m.tc).length / secs).toFixed(1),
		seeks: m.seeks.length,
		seekMsP50: +pct(m.seeks, 50).toFixed(1),
		seekMsP95: +pct(m.seeks, 95).toFixed(1)
	};
	console.log(`${label}: ${JSON.stringify(stats)}`);
	return stats;
}

const strip = await page.locator('.strip').boundingBox();
const y = strip.y + strip.height / 2;

for (const [label, ms] of [
	['scrub whole file in 4 s', 4000],
	['scrub whole file in 12 s', 12000]
]) {
	await page.evaluate(() => window.__reset());
	await page.mouse.move(strip.x + 1, y);
	await page.mouse.down();
	const t0 = await page.evaluate(() => performance.now());
	const start = Date.now();
	while (Date.now() - start < ms) {
		const f = (Date.now() - start) / ms;
		await page.mouse.move(strip.x + 1 + f * (strip.width - 2), y);
	}
	const t1 = await page.evaluate(() => performance.now());
	await page.mouse.up();
	const m = await page.evaluate(() => window.__m);
	const s = summarize(label, m, t0, t1);
	check(s.uiFpsWorst500ms >= 30, `${label}: playhead never below 30 updates/s (worst 500 ms window ${s.uiFpsWorst500ms})`);
}
await page.mouse.move(strip.x + strip.width * 0.4, y);
await page.mouse.down();
await page.mouse.move(strip.x + strip.width * 0.62, y, { steps: 20 });
await sleep(300);
await page.screenshot({ path: join(out, `u3-scrubbing-${tag}.png`) });
await page.mouse.up();
await page.mouse.move(strip.x + strip.width / 2, strip.y - 200);

const fps = await page.evaluate(() => Number(document.querySelector('[data-fps]').dataset.fps));

async function shuttle(key, presses, label) {
	await page.evaluate(() => window.__reset());
	const pressed = await page.evaluate(() => performance.now());
	for (let i = 0; i < presses; i++) await page.keyboard.press(key);
	await sleep(2750);
	const t1 = await page.evaluate(() => performance.now());
	await page.keyboard.press('k');
	const m = await page.evaluate(() => window.__m);
	const startupMs = Math.round(m.presented.find((t) => t > pressed) - pressed);
	const s = summarize(`${label} (first picture after ${startupMs} ms; steady state from 250 ms)`, m, pressed + 250, t1);
	const rate = 2 ** (presses - 1);
	const expected = Math.min(s.displayHz, fps * rate);
	check(
		s.videoFramesPerSec >= 0.9 * expected,
		`${label}: picture changes ${s.videoFramesPerSec}/s of a possible ${expected.toFixed(0)}/s`
	);
}

for (const [key, presses, label] of [
	['l', 1, 'play L 1x'],
	['l', 2, 'play L 2x'],
	['l', 3, 'play L 4x'],
	['j', 1, 'reverse J 1x'],
	['j', 3, 'reverse J 4x'],
	['l', 4, 'play L 8x'],
	['j', 4, 'reverse J 8x']
]) {
	await page.mouse.click(strip.x + strip.width * 0.5, y);
	await settle();
	await shuttle(key, presses, label);
}

await page.mouse.click(strip.x + strip.width * 0.3, y);
let info = await settle();
const steps = [];
for (let i = 0; i < 40; i++) {
	await page.keyboard.press('ArrowRight');
	steps.push(await settle());
}
const first = info;
const frames = [first, ...steps];
const distinct = frames.every((f, i) => i === 0 || f.hash !== frames[i - 1].hash);
check(distinct, `40 ArrowRight steps each show a new picture`);
check(
	frames.every((f, i) => f.readout === first.readout + i),
	`readout advances one frame per step (${first.readout} -> ${frames.at(-1).readout})`
);
if (barcode) {
	check(
		frames.every((f, i) => f.barcode === first.barcode + i),
		`burned-in frame numbers are consecutive: ${frames.map((f) => f.barcode).join(',')}`
	);
	check(
		frames.every((f) => f.barcode === f.readout),
		'readout frame equals the burned-in frame on every step'
	);
}
await page.screenshot({ path: join(out, `u3-stepped-${tag}.png`) });

const back = [];
for (let i = 0; i < 10; i++) {
	await page.keyboard.press('ArrowLeft');
	back.push(await settle());
}
check(back.every((f, i) => f.readout === frames.at(-1).readout - 1 - i), 'ArrowLeft steps back one frame each');
if (barcode) check(back.every((f) => f.barcode === f.readout), 'burned-in frame matches readout stepping back');

info = await settle();
await page.keyboard.press('Shift+ArrowRight');
const sec = await settle();
check(sec.readout === info.readout + Math.round(fps), `Shift+Right moves one second (${info.readout} -> ${sec.readout})`);

info = await settle();
for (let i = 0; i < 30; i++) {
	await page.keyboard.press('ArrowRight');
	await sleep(33);
}
const held = await settle();
check(held.readout === info.readout + 30, `30 fast steps at key-repeat rate land 30 frames on (${info.readout} -> ${held.readout})`);
if (barcode) check(held.barcode === held.readout, 'after fast steps the picture matches the readout');

await browser.close();
console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
