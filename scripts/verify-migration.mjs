// Migrates a copy of a library's database and compares every row before and after. Run from the
// repo root:
//   node --experimental-strip-types scripts/verify-migration.mjs <library folder> [workdir]
// It copies clipper.db with its -wal and -shm into workdir, opens the copy with openLibrary (which
// backs up, migrates with foreign keys off, and checks references), then compares each table's
// rows on the columns it has both before and after. Rows a migration adds after the old ones are
// printed, not counted as changes, and so are columns it adds or drops. The library itself is only
// read.
import Database from 'better-sqlite3';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { openLibrary } from '../src/lib/server/library.ts';

const source = process.argv[2];
const dir = process.argv[3] ?? '/tmp/clipper-verify-migration';
if (!source) throw new Error('Usage: verify-migration.mjs <library folder> [workdir]');
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
for (const ext of ['', '-wal', '-shm']) {
	const file = join(source, `clipper.db${ext}`);
	if (existsSync(file)) copyFileSync(file, join(dir, `clipper.db${ext}`));
}

const tables = (db) =>
	db
		.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%'`)
		.all()
		.map((t) => t.name);
const columns = (db, table) => db.prepare(`SELECT name FROM pragma_table_info(?)`).all(table).map((c) => c.name);
const rows = (db, table, cols) => db.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(', ')} FROM "${table}" ORDER BY rowid`).all();
const on = (cols) => (r) => JSON.stringify(Object.fromEntries(cols.map((c) => [c, r[c]])));

const before = new Database(join(dir, 'clipper.db'), { readonly: true });
const shape = Object.fromEntries(tables(before).map((t) => [t, columns(before, t)]));
const old = Object.fromEntries(Object.entries(shape).map(([t, cols]) => [t, rows(before, t, cols)]));
const migrations = before.prepare('SELECT count(*) AS n FROM __drizzle_migrations').get().n;
before.close();

const lib = openLibrary(dir);
lib.close();

const after = new Database(join(dir, 'clipper.db'), { readonly: true });
let changed = 0;
for (const [table, cols] of Object.entries(shape)) {
	const now = columns(after, table);
	const kept = cols.filter((c) => now.includes(c));
	const added = now.filter((c) => !cols.includes(c));
	const dropped = cols.filter((c) => !now.includes(c));
	const was = old[table].map(on(kept));
	const is = rows(after, table, kept).map(on(kept));
	const differ = is.length < was.length || was.some((r, i) => r !== is[i]);
	if (differ) changed++;
	const notes = [differ && 'CHANGED', added.length && `added ${added.join(', ')}`, dropped.length && `dropped ${dropped.join(', ')}`].filter(Boolean);
	console.log(`${table}: ${was.length} rows before, ${is.length} after${notes.map((n) => `  ${n}`).join('')}`);
	if (!differ) for (const r of is.slice(was.length)) console.log(`  new row ${r}`);
}
const broken = after.pragma('foreign_key_check').length;
const ran = after.prepare('SELECT count(*) AS n FROM __drizzle_migrations').get().n - migrations;
after.close();
console.log(`${ran} migrations ran, ${changed} tables changed, ${broken} broken references`);
if (changed || broken) process.exitCode = 1;
