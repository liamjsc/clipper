#!/usr/bin/env node
// Plays a draft with a song on the Highlights page in Chrome (headless, the installed Google Chrome)
// and measures the song against the clips. Run from the repo root:
//   node --experimental-strip-types scripts/verify-preview-music.mjs <highlights url with ?reel=<id>> [--out dir]
// Every animation frame it reads the clock of the deck on screen and the clock of the song's <audio>,
// and turns both into reel time: the deck's line start plus how far into the line it is, and the
// song's start plus how far into the song it is, loops counted. It plays from 0, pauses, seeks three
// times by clicking the scrub lane, and scrubs across it, all while playing. Each step reports how far
// the song ran from the clips while both played, and fails past 50 ms. A clock plays in a frame where
// it moved at least 40% of the frame's time: a deck's clock creeps for about 80 ms as it starts (5, 0,
// 11, 0, 0, 12 ms steps), while its picture is at most 30 ms late (verify-timeline-joins.mjs). The worst
// offset counting those start-up frames is printed too. The reel's lines must come from one file with
// no two lines sharing a moment of it, so the deck's time names its line.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { lineLength, lineStarts } from '../src/lib/timeline.ts';
import { REEL_FPS, titleFrames } from '../src/lib/reels.ts';

const argv = process.argv.slice(2);
const url = argv.find((a) => a.startsWith('http'));
const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : '/tmp/clipper';
const reelId = url && new URL(url).searchParams.get('reel');
if (!url || !reelId) {
	console.error('usage: verify-preview-music.mjs <highlights url with ?reel=<id>> [--out dir]');
	process.exit(2);
}
mkdirSync(out, { recursive: true });

const IN_STEP_S = 0.05;
/** The most a playing clock moves between two animation frames; a bigger step is a seek. */
const STEP_S = 0.05;
/** The least share of a frame's time a clock moves in it to count as playing. */
const RUNNING = 0.4;
let failures = 0;
const check = (ok, label) => {
	console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
	if (!ok) failures++;
};

const reel = await (await fetch(new URL(`/api/reels/${reelId}`, url))).json();
const songs = await (await fetch(new URL('/api/music', url))).json();
const songS = songs.find((s) => s.name === reel.musicPath)?.durationS;
if (!reel.musicPath || !songS) throw new Error(`reel ${reelId} has no song with a known length`);
const starts = lineStarts(reel.lines, reel.titleS);
const titleEnd = titleFrames(reel.titleS) / REEL_FPS;
console.log(`reel ${reelId}: ${reel.lines.length} lines, title ${reel.titleS} s, song ${reel.musicPath} (${songS.toFixed(3)} s) from ${reel.musicStartS} s`);

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => document.querySelector('[data-deck="0"]')?.readyState >= 2 && document.querySelector('[data-song]')?.readyState >= 2, null, { timeout: 20000 });
await page.waitForTimeout(800);

await page.evaluate(() => {
	const decks = [...document.querySelectorAll('[data-deck]')];
	const song = document.querySelector('[data-song]');
	const samples = (window.__music = []);
	const tick = (now) => {
		const on = decks.find((v) => v.classList.contains('on'));
		samples.push({ now, deck: on.currentTime, deckPaused: on.paused, song: song.currentTime, songPaused: song.paused });
		requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
});

/** The reel time a deck at `s` in its file shows: its line's start plus how far into the line it is. */
function deckTime(s) {
	const i = reel.lines.findIndex((l) => s >= l.inS - IN_STEP_S && s < l.outS + IN_STEP_S);
	if (i < 0) return null;
	const l = reel.lines[i];
	return starts[i] + Math.max(0, Math.min(lineLength(l), s - l.inS));
}

const marks = [];
const mark = async (label) => marks.push({ label, at: await page.evaluate(() => performance.now()) });
const strip = await page.locator('[data-scrub]').boundingBox();
const laneAt = (f) => ({ x: strip.x + strip.width * f, y: strip.y + strip.height / 2 });

await page.locator('[data-strip]').focus();
await mark('play from 0');
await page.keyboard.press('Space');
await page.waitForTimeout(4500);
await mark('pause');
await page.keyboard.press('Space');
await page.waitForTimeout(600);
await mark('play again');
await page.keyboard.press('Space');
await page.waitForTimeout(1500);
for (const f of [0.55, 0.2, 0.8]) {
	await mark(`seek to ${Math.round(f * 100)}% of the strip`);
	await page.mouse.click(laneAt(f).x, laneAt(f).y);
	await page.waitForTimeout(1500);
}
await mark('scrub from 15% to 65%');
await page.mouse.move(laneAt(0.15).x, laneAt(0.15).y);
await page.mouse.down();
for (let k = 1; k <= 20; k++) {
	const p = laneAt(0.15 + (0.5 * k) / 20);
	await page.mouse.move(p.x, p.y);
	await page.waitForTimeout(40);
}
await page.mouse.up();
await page.waitForTimeout(1500);
await mark('end');
await page.screenshot({ path: join(out, `preview-music-${reelId}.png`) });
const samples = await page.evaluate(() => window.__music);
await browser.close();
writeFileSync(join(out, `preview-music-${reelId}.json`), JSON.stringify({ reel, songS, marks, samples }));

for (const [i, m] of marks.slice(0, -1).entries()) {
	const until = marks[i + 1].at;
	const mine = samples.filter((s) => s.now >= m.at && s.now < until);
	const both = [];
	let starting = 0;
	let prev = null;
	for (const s of mine) {
		const t = deckTime(s.deck);
		const steps = prev ? [s.song - prev.song, s.deck - prev.deck] : [];
		const frame = prev ? (s.now - prev.now) / 1000 : 0;
		const moving = prev && !s.songPaused && !s.deckPaused && steps.every((d) => d > 0 && d < STEP_S);
		const running = moving && steps.every((d) => d >= RUNNING * frame);
		prev = s;
		if (!moving || t === null || t < titleEnd) continue;
		const loops = Math.max(0, Math.round((t - reel.musicStartS - s.song) / songS));
		const off = reel.musicStartS + s.song + loops * songS - t;
		if (running) both.push({ now: s.now, t, off });
		else if (Math.abs(off) > Math.abs(starting)) starting = off;
	}
	if (m.label === 'pause') {
		const late = mine.filter((s) => s.now > m.at + 100);
		check(late.length > 0 && late.every((s) => s.songPaused), `pause: the song stops with the clips (${late.filter((s) => !s.songPaused).length} of ${late.length} frames after 100 ms still playing)`);
		continue;
	}
	if (both.length === 0) {
		check(false, `${m.label}: never saw the song and the clips play together`);
		continue;
	}
	const offs = both.map((b) => b.off * 1000);
	const worst = offs.reduce((w, o) => (Math.abs(o) > Math.abs(w) ? o : w), 0);
	const sorted = [...offs].sort((a, b) => a - b);
	console.log(
		`${m.label}: ${both.length} frames from ${both[0].t.toFixed(2)} to ${both.at(-1).t.toFixed(2)} s, song − clips median ${sorted[Math.floor(sorted.length / 2)].toFixed(1)} ms, first ${offs[0].toFixed(1)} ms, worst ${worst.toFixed(1)} ms (${(starting * 1000).toFixed(1)} ms counting frames where a clock was starting)`
	);
	check(Math.abs(worst) <= 50, `${m.label}: the song stays within 50 ms of the clips`);
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
