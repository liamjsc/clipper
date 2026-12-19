#!/usr/bin/env node
// Loops a clip in Chrome (headless, the installed Google Chrome) and checks that its out frame never
// reaches the screen.
//   node scripts/verify-loop.mjs <editor url with ?clip=<id>> <in s> <out s> <fps> [--loops 30]
//   node scripts/verify-loop.mjs <clips page url> <in s> <out s> <fps> --card <clip id> [--loops 30]
// It reads every frame Chrome's compositor puts on screen from a trace
// (VideoFrameCompositor::SetCurrentFrame), not from requestVideoFrameCallback. A frame callback can
// come a display frame late or not at all. On 60 fps footage with the wrap from before 2026-12-18,
// runs that counted callbacks saw the out frame in 0 to 5 of 30 loops, and runs that read the trace
// saw it in 11 to 26.
import { readFileSync, rmSync } from 'node:fs';
import { chromium } from 'playwright-core';

const argv = process.argv.slice(2);
const flag = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const [url, inArg, outArg, fpsArg] = argv;
const card = flag('--card');
const loops = Number(flag('--loops') ?? 30);
const [inS, outS, fps] = [inArg, outArg, fpsArg].map(Number);
if (!url?.startsWith('http') || !(outS > inS) || !(fps > 0)) {
	console.error('usage: verify-loop.mjs <editor url with ?clip=<id> | clips url> <in s> <out s> <fps> [--card <clip id>] [--loops 30]');
	process.exit(2);
}
const inF = Math.round(inS * fps);
const outF = Math.round(outS * fps);

let failures = 0;
const check = (ok, label) => {
	console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
	if (!ok) failures++;
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(url);
await page.waitForLoadState('networkidle');
const video = card ? `[data-card="${card}"] video` : 'video';
if (card) await page.click(`[data-card="${card}"] [data-thumb]`);
await page.waitForSelector(video);
// Headless Chrome leaves an unmuted video at its start with paused false.
await page.evaluate((s) => (document.querySelector(s).muted = true), video);
if (!card) {
	await page.waitForTimeout(500);
	await page.evaluate(() => document.activeElement?.blur());
	if (await page.evaluate((s) => document.querySelector(s).paused, video)) await page.keyboard.press('k');
}
await page.waitForTimeout(500);
const trace = `/tmp/clipper-verify-loop-${process.pid}.json`;
await browser.startTracing(page, { path: trace, categories: ['media'] });
await page.waitForTimeout((loops + 1) * (outS - inS) * 1000);
await browser.stopTracing();
await browser.close();

const frames = JSON.parse(readFileSync(trace, 'utf8'))
	.traceEvents.filter((e) => e.name === 'VideoFrameCompositor::SetCurrentFrame')
	.sort((a, b) => a.ts - b.ts)
	.map((e) => Math.round((Number(/timestamp:(\d+)/.exec(e.args.frame)[1]) * fps) / 1e6));
rmSync(trace);
const wraps = frames.flatMap((f, i) => (i > 0 && f < frames[i - 1] - 2 ? [i] : [])).slice(0, loops);
const shown = frames.slice(0, wraps.at(-1) ?? frames.length);
const past = shown.filter((f) => f >= outF);
const before = shown.filter((f) => f < inF);
const lastFrame = wraps.filter((i) => frames[i - 1] === outF - 1).length;

console.log(`clip frames ${inF} to ${outF - 1}, out frame ${outF}, ${shown.length} frames on screen over ${wraps.length} loops`);
check(wraps.length === loops, `looped ${wraps.length} times`);
check(past.length === 0, `the out frame or later reached the screen ${past.length} times`);
check(before.length === 0, `a frame before the in frame reached the screen ${before.length} times`);
check(wraps.every((i) => frames[i] === inF), `every loop restarted on the in frame: ${[...new Set(wraps.map((i) => frames[i]))].join(', ')}`);
console.log(`${lastFrame} of ${wraps.length} loops ended on the clip's last frame`);
process.exit(failures ? 1 : 0);
