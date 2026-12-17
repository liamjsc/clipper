#!/usr/bin/env node
// Plays a reel's timeline in Chrome (headless, the installed Google Chrome) and measures each join.
//   node scripts/verify-timeline-joins.mjs <highlights url with ?reel=<id>> [--out dir]
// It records every frame each of the player's two <video> elements presents
// (requestVideoFrameCallback) and when each one goes on screen. At each join it reports the last
// frame of the line ending and how it compares with the line's out frame, any frame past the out
// frame shown on screen, and how late the next line's first moving frame came against a perfect cut,
// where the last frame holds one frame and each frame of the next line one frame after it. Negative
// is early, which skips frames. Chrome sometimes presents two frames between callbacks, so a frame
// counts as shown when presentedFrames says so. A frame is its mediaTime times the
// proxy's frame rate. Reading barcodes off the picture in each callback was tried and dropped: the
// canvas work delayed the player's own animation frames, and drawImage can grab a newer frame than
// the callback's.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const argv = process.argv.slice(2);
const url = argv.find((a) => a.startsWith('http'));
const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : '/tmp/clipper';
const reelId = url && new URL(url).searchParams.get('reel');
if (!url || !reelId) {
	console.error('usage: verify-timeline-joins.mjs <highlights url with ?reel=<id>> [--out dir]');
	process.exit(2);
}
mkdirSync(out, { recursive: true });

let failures = 0;
const check = (ok, label) => {
	console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
	if (!ok) failures++;
};
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const reel = await (await fetch(new URL(`/api/reels/${reelId}`, url))).json();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => document.querySelector('[data-deck="0"]')?.readyState >= 2, null, { timeout: 20000 });
await page.waitForTimeout(800);

await page.evaluate(() => {
	const decks = [...document.querySelectorAll('[data-deck]')];
	const m = (window.__joins = { frames: [], on: [] });
	decks.forEach((v, deck) => {
		v.muted = true;
		const onFrame = (now, meta) => {
			m.frames.push({ deck, now, at: meta.expectedDisplayTime, mediaTime: meta.mediaTime, presented: meta.presentedFrames });
			v.requestVideoFrameCallback(onFrame);
		};
		v.requestVideoFrameCallback(onFrame);
		new MutationObserver(() => {
			if (v.classList.contains('on')) m.on.push({ deck, at: performance.now() });
		}).observe(v, { attributes: true, attributeFilter: ['class'] });
	});
	m.on.push({ deck: decks.findIndex((v) => v.classList.contains('on')), at: 0 });
});

const total = await page.locator('[data-clock]').textContent();
const started = await page.evaluate(() => performance.now());
await page.keyboard.press('Space');
await page.waitForFunction(() => document.querySelector('[data-play]')?.textContent === '❚❚', null, { timeout: 5000 });
await page.waitForFunction(() => document.querySelector('[data-play]')?.textContent === '▶', null, { timeout: 120000, polling: 100 });
const { frames, on } = await page.evaluate(() => window.__joins);
await page.screenshot({ path: join(out, 'tl-joins-end.png') });
await browser.close();
writeFileSync(join(out, `tl-joins-${reelId}.json`), JSON.stringify({ reel, frames, on }, null, 1));

/** Which deck was on screen at a time. */
const onAt = (t) => on.filter((o) => o.at <= t).at(-1)?.deck ?? 0;
const fpsOf = (deck) => {
	const deltas = [];
	const ds = frames.filter((f) => f.deck === deck);
	for (let i = 1; i < ds.length; i++) {
		const d = ds[i].mediaTime - ds[i - 1].mediaTime;
		if (d > 0.001 && d < 0.1) deltas.push(d);
	}
	return 1 / median(deltas);
};
const fps = Math.round(median([fpsOf(0), fpsOf(1)].filter(Number.isFinite)) * 1000) / 1000;
const frameOf = (f) => Math.round(f.mediaTime * fps);
const lines = reel.lines.map((l, i) => ({ ...l, deck: i % 2, inF: Math.round(l.inS * fps), outF: Math.round(l.outS * fps) }));
console.log(`reel ${reelId}: ${lines.length} lines, title ${reel.titleS} s, ${fps} fps, clock ${total}, ${frames.length} frames recorded`);

let prevStart = 0;
const spans = lines.map((l) => {
	const mine = frames.filter((f) => f.deck === l.deck && f.at >= prevStart && frameOf(f) >= l.inF - 1 && frameOf(f) <= l.outF + 3);
	const moving = mine.filter((f) => frameOf(f) > l.inF);
	if (moving.length) prevStart = moving[0].at;
	return { ...l, mine, moving };
});

const titleShown = spans[0].moving[0] ? spans[0].moving[0].at - started : NaN;
console.log(`title: line 1's second frame showed ${(titleShown / 1000).toFixed(3)} s after Space (title ${reel.titleS} s + one frame)`);

const frameMs = 1000 / fps;
const offsets = [];
for (let i = 0; i + 1 < spans.length; i++) {
	const a = spans[i];
	const b = spans[i + 1];
	const shown = a.mine.filter((f) => onAt(f.at) === a.deck);
	const last = shown.filter((f) => frameOf(f) < a.outF).at(-1);
	const over = shown.filter((f) => frameOf(f) >= a.outF);
	const cue = frames.filter((f) => f.deck === b.deck && frameOf(f) === b.inF && f.at < (b.moving[0]?.at ?? Infinity)).at(-1);
	const next = b.moving[0];
	if (!last || !next) {
		check(false, `join ${i + 1}→${i + 2}: no frames recorded (last ${!!last}, next ${!!next})`);
		continue;
	}
	const k = frameOf(next);
	const offset = next.at - last.at - (a.outF - frameOf(last) + k - b.inF) * frameMs;
	offsets.push(offset);
	const swapAt = on.find((o) => o.deck === b.deck && o.at > last.at)?.at ?? Infinity;
	const after = frames.find((f) => f.deck === a.deck && f.at > last.at);
	const unrecorded = after ? Math.max(0, after.presented - last.presented - 1) : 0;
	const lastShown = frameOf(last) + [...Array(unrecorded).keys()].filter((n) => last.at + (n + 1) * frameMs < swapAt).length;
	const short = a.outF - 1 - lastShown;
	const dropped = cue ? k - b.inF - (next.presented - cue.presented) : '?';
	console.log(
		`join ${i + 1}→${i + 2}: last frame ${lastShown} of [${a.inF}, ${a.outF}) (${short} short), ${over.length} past it on screen; next line moved to ${k} of [${b.inF}, ${b.outF}) ${offset >= 0 ? '+' : ''}${offset.toFixed(1)} ms (${(offset / frameMs).toFixed(2)} frames) off a perfect cut, ${dropped} frames never shown`
	);
	check(over.length === 0, `join ${i + 1}→${i + 2} shows no frame past the out frame`);
	check(short === 0 && !(dropped > 1), `join ${i + 1}→${i + 2} shows the ending line's last frame and loses at most one frame of the next`);
}
if (offsets.length) {
	const worst = Math.max(...offsets.map(Math.abs));
	console.log(`cuts: median ${median(offsets).toFixed(1)} ms, worst ${worst.toFixed(1)} ms (${(worst / frameMs).toFixed(2)} frames) off perfect`);
	check(worst <= 2 * frameMs + 1, 'every cut lands within two frames');
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
