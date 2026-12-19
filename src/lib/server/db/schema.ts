import { sql } from 'drizzle-orm';
import { integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { EXPORT_MODES, MISSING, PROXY_STATUSES, REEL_AUDIO, REEL_ORDERS, REEL_STATUSES, YOUTUBE_PRIVACY } from '../../domain.ts';
import type { Crop } from '../../crop.ts';
import type { ReelFilter } from '../../reels.ts';
import type { ZoomDefaults } from '../../zoomDefaults.ts';

const id = () => integer('id').primaryKey({ autoIncrement: true });
const createdAt = () =>
	text('created_at')
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`);

export const gyms = sqliteTable('gyms', {
	id: id(),
	name: text('name').notNull()
});

/**
 * One run: usually the videos recorded on `date` (`YYYY-MM-DD`, see `sessionDate`). A second run on
 * the same day can be its own session. `name` is null until someone types one, and then the name is
 * the date written out (`sessionName`).
 */
export const sessions = sqliteTable('sessions', {
	id: id(),
	date: text('date').notNull(),
	name: text('name'),
	gymId: integer('gym_id').references(() => gyms.id, { onDelete: 'set null' }),
	notes: text('notes')
});

/** A folder clipper scans for footage, subfolders included. */
export const folders = sqliteTable('folders', {
	id: id(),
	path: text('path').notNull().unique(),
	addedAt: text('added_at')
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`)
});

/** One video file, read in place. Its file name is unique in the library, whatever the case. */
export const sources = sqliteTable(
	'sources',
	{
		id: id(),
		sessionId: integer('session_id')
			.notNull()
			.references(() => sessions.id),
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
		error: text('error'),
		/** The rect each framing preset snaps to for every clip in the file (`ZoomDefaults`), or null when none is saved. */
		zoomDefaults: text('zoom_defaults', { mode: 'json' }).$type<ZoomDefaults>()
	},
	(t) => [uniqueIndex('sources_file_name_unique').on(sql`${t.fileName} COLLATE NOCASE`)]
);

export const clips = sqliteTable('clips', {
	id: id(),
	sessionId: integer('session_id')
		.notNull()
		.references(() => sessions.id, { onDelete: 'cascade' }),
	sourceId: integer('source_id')
		.notNull()
		.references(() => sources.id, { onDelete: 'cascade' }),
	inS: real('in_s').notNull(),
	outS: real('out_s').notNull(),
	note: text('note'),
	createdAt: createdAt(),
	/** The clip's framing (`Crop` in `src/lib/crop.ts`), or null for the full frame. A line takes it when a fill makes the line. */
	crop: text('crop', { mode: 'json' }).$type<Crop>()
});

export const players = sqliteTable('players', {
	id: id(),
	name: text('name').notNull()
});

/**
 * What a tag says happened. `key` is the one letter that tags it in the editor. The padding, when
 * set, replaces a reel's padding on that side for clips tagged with the action (`clipPadding`).
 */
export const actions = sqliteTable('actions', {
	id: id(),
	key: text('key').notNull().unique(),
	label: text('label').notNull(),
	sort: integer('sort').notNull(),
	padBeforeS: real('pad_before_s'),
	padAfterS: real('pad_after_s')
});

export const clipTags = sqliteTable('clip_tags', {
	id: id(),
	clipId: integer('clip_id')
		.notNull()
		.references(() => clips.id, { onDelete: 'cascade' }),
	actionId: integer('action_id')
		.notNull()
		.references(() => actions.id),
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

/** A highlight video: a filter over the clips, how to cut them, and the rendered file. */
export const reels = sqliteTable('reels', {
	id: id(),
	name: text('name').notNull(),
	filter: text('filter', { mode: 'json' }).$type<ReelFilter>().notNull(),
	padBeforeS: real('pad_before_s').notNull().default(1.5),
	padAfterS: real('pad_after_s').notNull().default(1.5),
	order: text('order', { enum: REEL_ORDERS }).notNull().default('time'),
	audio: text('audio', { enum: REEL_AUDIO }).notNull().default('original'),
	/** How long the opening title holds, in seconds. 0 is no title. */
	titleS: real('title_s').notNull().default(2),
	/** A file name in the library's `music/` folder, or null for no music. */
	musicPath: text('music_path'),
	musicGain: real('music_gain').notNull().default(1),
	/** The clips' own sound under the music. 1 when there is no music. */
	originalGain: real('original_gain').notNull().default(1),
	/** The highlight time, in seconds, of the song's first sample. Negative opens the highlight partway into the song. 0 with no music. */
	musicStartS: real('music_start_s').notNull().default(0),
	status: text('status', { enum: REEL_STATUSES }).notNull().default('draft'),
	progress: real('progress').notNull().default(0),
	path: text('path'),
	durationS: real('duration_s'),
	error: text('error'),
	createdAt: createdAt(),
	renderedAt: text('rendered_at'),
	youtubeId: text('youtube_id'),
	/** What the next upload asks for. After an upload, what YouTube set. */
	youtubePrivacy: text('youtube_privacy', { enum: YOUTUBE_PRIVACY }).notNull().default('unlisted'),
	youtubeUploadedAt: text('youtube_uploaded_at'),
	/** Lines a draft lost because their clips were deleted, until its lines are next saved. */
	lostLines: integer('lost_lines').notNull().default(0)
});

/**
 * A reel's lines: the clips it renders, in order, with the span of its source each one uses. A
 * draft's lines change until it is queued. Then they are the snapshot, so a render that restarts
 * cuts the same spans.
 */
export const reelClips = sqliteTable(
	'reel_clips',
	{
		reelId: integer('reel_id')
			.notNull()
			.references(() => reels.id, { onDelete: 'cascade' }),
		clipId: integer('clip_id')
			.notNull()
			.references(() => clips.id, { onDelete: 'cascade' }),
		position: integer('position').notNull(),
		inS: real('in_s').notNull(),
		outS: real('out_s').notNull(),
		/** The line's framing (`Crop` in `src/lib/crop.ts`), or null for the full frame. */
		crop: text('crop', { mode: 'json' }).$type<Crop>()
	},
	(t) => [primaryKey({ columns: [t.reelId, t.position] })]
);

export type Folder = typeof folders.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Source = typeof sources.$inferSelect;
export type Clip = typeof clips.$inferSelect;
export type Player = typeof players.$inferSelect;
export type Action = typeof actions.$inferSelect;
export type Gym = typeof gyms.$inferSelect;
export type ClipTag = typeof clipTags.$inferSelect;
export type Export = typeof exports.$inferSelect;
export type Reel = typeof reels.$inferSelect;
export type ReelClip = typeof reelClips.$inferSelect;
