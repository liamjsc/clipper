import { app, BrowserWindow, dialog, shell, type Event } from 'electron';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = app.getAppPath();
const bin = app.isPackaged ? dirname(process.execPath) : join(root, 'electron', 'bin', process.arch);

// A run with CLIPPER_LIBRARY set is a test or a runner, so Chromium's profile stays out of the
// user's Application Support folder, which also holds clipper's settings file.
if (process.env.CLIPPER_LIBRARY) app.setPath('userData', join(resolve(process.env.CLIPPER_LIBRARY), '.electron'));

/** Starts the built SvelteKit server on a free port on 127.0.0.1 and returns its origin. */
async function startServer(): Promise<string> {
	const server = createServer();
	await new Promise<void>((listening, failed) => server.once('error', failed).listen(0, '127.0.0.1', listening));
	const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	// adapter-node reads these when its handler loads. Without ORIGIN it assumes https, and
	// SvelteKit then refuses every form post as cross-site.
	Object.assign(process.env, {
		ORIGIN: origin,
		BODY_SIZE_LIMIT: 'Infinity',
		FFMPEG: join(bin, 'ffmpeg'),
		FFPROBE: join(bin, 'ffprobe')
	});
	// The server finds its migrations at ./drizzle.
	process.chdir(root);
	const { handler } = await import(pathToFileURL(join(root, 'build', 'handler.js')).href);
	server.on('request', handler);
	return origin;
}

function openWindow(origin: string): BrowserWindow {
	const win = new BrowserWindow({
		width: 1440,
		height: 900,
		minWidth: 1100,
		minHeight: 700,
		title: 'clipper',
		backgroundColor: '#0b0c0e'
	});
	const inApp = (url: string) => url === origin || url.startsWith(`${origin}/`);
	const web = (url: string) => /^https?:\/\//.test(url);
	// Google's sign-in refuses embedded windows, so Connect finishes in the user's browser. The
	// window reloads when the user comes back, to show the new connection.
	let signingIn = false;
	const leave = (event: Event, url: string) => {
		if (inApp(url)) return;
		event.preventDefault();
		if (web(url)) shell.openExternal(url);
	};
	win.webContents.on('will-navigate', leave);
	win.webContents.on('will-redirect', (event, url) => {
		if (!inApp(url) && web(url)) signingIn = true;
		leave(event, url);
	});
	win.on('focus', () => {
		if (!signingIn) return;
		signingIn = false;
		win.webContents.reload();
	});
	win.webContents.setWindowOpenHandler(({ url }) => {
		if (inApp(url)) win.loadURL(url);
		else if (web(url)) shell.openExternal(url);
		return { action: 'deny' };
	});
	win.loadURL(origin);
	return win;
}

// Two servers on one library would run two job queues over the same files.
if (!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	let win: BrowserWindow | undefined;
	app.on('second-instance', () => {
		if (win?.isMinimized()) win.restore();
		win?.focus();
	});
	app.on('window-all-closed', () => app.quit());
	// Not a top-level await: Electron holds back `ready` until the main module has run.
	app.whenReady()
		.then(startServer)
		.then(
			(origin) => (win = openWindow(origin)),
			(e: unknown) => {
				dialog.showErrorBox("clipper couldn't start", e instanceof Error ? e.message : String(e));
				app.quit();
			}
		);
}
