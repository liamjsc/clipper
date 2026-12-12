import { sql } from 'drizzle-orm';
import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { ACTIONS, EXPORT_MODES, MISSING, PROXY_STATUSES } from '../../domain.ts';

const id = () => integer('id').primaryKey({ autoIncrement: true });
const createdAt = () =>
	text('created_at')
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`);

export const gyms = sqliteTable('gyms', {
	id: id(),
	name: text('name').notNull()
});

export const teams = sqliteTable('teams', {
	id: id(),
	name: text('name').notNull()
});

export const games = sqliteTable('games', {
	id: id(),
	date: text('date').notNull(),
	name: text('name').notNull(),
	gymId: integer('gym_id').references(() => gyms.id, { onDelete: 'set null' }),
	teamAId: integer('team_a_id').references(() => teams.id, { onDelete: 'set null' }),
	teamBId: integer('team_b_id').references(() => teams.id, { onDelete: 'set null' }),
	notes: text('notes')
});

/** A folder clipper scans for footage, top level only. */
export const folders = sqliteTable('folders', {
	id: id(),
	path: text('path').notNull().unique(),
	addedAt: text('added_at')
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`)
});

export const sources = sqliteTable('sources', {
	id: id(),
	gameId: integer('game_id')
		.notNull()
		.references(() => games.id),
	path: text('path').notNull().unique(),
	/** Null for a file the user added on its own. */
	folderId: integer('folder_id').references(() => folders.id, { onDelete: 'set null' }),
	missing: text('missing', { enum: MISSING }),
	fileName: text('file_name').notNull(),
	chapterGroup: text('chapter_group').notNull(),
	chapterIndex: integer('chapter_index').notNull(),
	durationS: real('duration_s').notNull(),
	fps: real('fps').notNull(),
	width: integer('width').notNull(),
	height: integer('height').notNull(),
	codec: text('codec').notNull(),
	sizeBytes: integer('size_bytes').notNull(),
	recordedAt: text('recorded_at').notNull(),
	proxyStatus: text('proxy_status', { enum: PROXY_STATUSES }).notNull().default('pending'),
	proxyPath: text('proxy_path'),
	thumbsPath: text('thumbs_path'),
	thumbsCount: integer('thumbs_count'),
	error: text('error')
});

export const clips = sqliteTable('clips', {
	id: id(),
	gameId: integer('game_id')
		.notNull()
		.references(() => games.id, { onDelete: 'cascade' }),
	sourceId: integer('source_id')
		.notNull()
		.references(() => sources.id, { onDelete: 'cascade' }),
	inS: real('in_s').notNull(),
	outS: real('out_s').notNull(),
	note: text('note'),
	createdAt: createdAt()
});

export const players = sqliteTable('players', {
	id: id(),
	name: text('name').notNull(),
	number: text('number'),
	teamId: integer('team_id').references(() => teams.id, { onDelete: 'set null' }),
	hotkey: text('hotkey').unique()
});

export const clipTags = sqliteTable('clip_tags', {
	id: id(),
	clipId: integer('clip_id')
		.notNull()
		.references(() => clips.id, { onDelete: 'cascade' }),
	action: text('action', { enum: ACTIONS }).notNull(),
	playerId: integer('player_id').references(() => players.id, { onDelete: 'set null' }),
	points: integer('points')
});

export const exports = sqliteTable('exports', {
	id: id(),
	clipId: integer('clip_id')
		.notNull()
		.references(() => clips.id, { onDelete: 'cascade' }),
	path: text('path').notNull(),
	mode: text('mode', { enum: EXPORT_MODES }).notNull(),
	createdAt: createdAt()
});

export type Folder = typeof folders.$inferSelect;
export type Game = typeof games.$inferSelect;
export type Source = typeof sources.$inferSelect;
export type Clip = typeof clips.$inferSelect;
export type Player = typeof players.$inferSelect;
export type Team = typeof teams.$inferSelect;
export type Gym = typeof gyms.$inferSelect;
export type ClipTag = typeof clipTags.$inferSelect;
export type Export = typeof exports.$inferSelect;
