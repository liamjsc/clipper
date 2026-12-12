import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseSettings, startingLibrary } from '../settings.ts';
import * as schema from './db/schema.ts';

export type Db = BetterSQLite3Database<typeof schema>;

/** An open library: the folder clipper writes to, and its database. */
export type Library = {
	root: string;
	raw: string;
	proxy: string;
	thumbs: string;
	clips: string;
	reels: string;
	/** Songs for reels, put there by the user or by Add a song. */
	music: string;
	db: Db;
	close: () => void;
};

const SETTINGS_FILE = join(homedir(), 'Library', 'Application Support', 'clipper', 'settings.json');

/** True when `CLIPPER_LIBRARY` is set. Then the settings file is never read or written. */
export const PINNED = Boolean(process.env.CLIPPER_LIBRARY);

/** Creates whatever is missing at `root`, opens its database, and runs new migrations. */
export function openLibrary(root: string): Library {
	const dirs = {
		raw: join(root, 'raw'),
		proxy: join(root, 'proxy'),
		thumbs: join(root, 'thumbs'),
		clips: join(root, 'clips'),
		reels: join(root, 'reels'),
		music: join(root, 'music')
	};
	for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true });
	const sqlite = new Database(join(root, 'clipper.db'));
	try {
		sqlite.pragma('journal_mode = WAL');
		const db = drizzle(sqlite, { schema });
		migrateSafely(sqlite, db, root);
		sqlite.pragma('foreign_keys = ON');
		// A library from before footage folders scanned only raw/. Version 1 marks that raw/ was
		// added once, so removing it from Footage later sticks.
		if (sqlite.pragma('user_version', { simple: true }) === 0) {
			db.insert(schema.folders).values({ path: dirs.raw }).onConflictDoNothing().run();
			sqlite.pragma('user_version = 1');
		}
		// No job runs on a library that is just opening, so a running proxy or reel was cut off.
		db.update(schema.sources).set({ proxyStatus: 'pending' }).where(eq(schema.sources.proxyStatus, 'running')).run();
		db.update(schema.reels).set({ status: 'queued', progress: 0 }).where(eq(schema.reels.status, 'rendering')).run();
		return { root, ...dirs, db, close: () => sqlite.close() };
	} catch (e) {
		sqlite.close();
		throw e;
	}
}

/**
 * Migrates with foreign keys off. drizzle runs all migrations in one transaction, where PRAGMA
 * foreign_keys does nothing, so a migration that rebuilds a table would otherwise fire its
 * ON DELETE actions. Before migrating an existing library it copies the database to
 * `clipper-before-<when>.db`, and it stops if the migration breaks a reference.
 */
function migrateSafely(sqlite: Database.Database, db: Db, root: string): void {
	const migrationsFolder = resolve('drizzle');
	const newest = readMigrationFiles({ migrationsFolder }).at(-1)?.folderMillis ?? 0;
	const tracked = sqlite.prepare(`SELECT 1 FROM sqlite_master WHERE name = '__drizzle_migrations'`).get();
	const applied = tracked
		? Number((sqlite.prepare('SELECT max(created_at) AS at FROM __drizzle_migrations').get() as { at: number | null }).at ?? 0)
		: 0;
	sqlite.pragma('foreign_keys = OFF');
	if (!tracked || applied >= newest) {
		migrate(db, { migrationsFolder });
		return;
	}
	const backup = join(root, `clipper-before-${newest}.db`);
	if (!existsSync(backup)) sqlite.prepare('VACUUM INTO ?').run(backup);
	const broken = () => (sqlite.pragma('foreign_key_check') as unknown[]).length;
	const before = broken();
	migrate(db, { migrationsFolder });
	const added = broken() - before;
	if (added > 0) throw new Error(`Migrating ${root}/clipper.db broke ${added} references. The database from before is ${backup}.`);
}

function readSettingsFile(): string | null {
	try {
		return readFileSync(SETTINGS_FILE, 'utf8');
	} catch {
		return null;
	}
}

const cache = globalThis as { clipperLibrary?: Library };

/** The open library. The first call opens the one the settings name. */
export function library(): Library {
	return (cache.clipperLibrary ??= openLibrary(
		startingLibrary(process.env.CLIPPER_LIBRARY, PINNED ? {} : parseSettings(readSettingsFile()), homedir())
	));
}

/** Makes `next` the open library, closes the one before it, and saves the choice for the next start. */
export function setLibrary(next: Library): void {
	const previous = cache.clipperLibrary;
	cache.clipperLibrary = next;
	if (previous && previous !== next) previous.close();
	if (PINNED) return;
	mkdirSync(dirname(SETTINGS_FILE), { recursive: true });
	writeFileSync(`${SETTINGS_FILE}.part`, JSON.stringify({ library: next.root }, null, '\t') + '\n');
	renameSync(`${SETTINGS_FILE}.part`, SETTINGS_FILE);
}

export const FFMPEG = process.env.FFMPEG || 'ffmpeg';
export const FFPROBE = process.env.FFPROBE || 'ffprobe';

export type Tools = { ffmpeg: boolean; ffprobe: boolean };

export function checkTools(): Tools {
	const works = (bin: string) => spawnSync(bin, ['-version'], { stdio: 'ignore' }).status === 0;
	return { ffmpeg: works(FFMPEG), ffprobe: works(FFPROBE) };
}
