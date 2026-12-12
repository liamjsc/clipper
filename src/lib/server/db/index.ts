import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { resolve } from 'node:path';
import { ensureLibrary, paths } from '../library.ts';
import * as schema from './schema.ts';

export type Db = BetterSQLite3Database<typeof schema>;

const cache = globalThis as { clipperDb?: Db };

function open(): Db {
	ensureLibrary();
	const sqlite = new Database(paths.db);
	sqlite.pragma('journal_mode = WAL');
	sqlite.pragma('foreign_keys = ON');
	const db = drizzle(sqlite, { schema });
	migrate(db, { migrationsFolder: resolve('drizzle') });
	return db;
}

export const db: Db = (cache.clipperDb ??= open());
export * from './schema.ts';
