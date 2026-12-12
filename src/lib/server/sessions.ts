import { sql } from 'drizzle-orm';
import { sessionName } from '../sessions.ts';
import { sessions, type Db } from './db/index.ts';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** A new session for a recording that starts at `startsAt`, named from its weekday and time. */
export function createSession(tx: Tx, startsAt: string): number {
	return tx.insert(sessions).values({ name: sessionName(startsAt), startsAt }).returning({ id: sessions.id }).get().id;
}

/**
 * Brings every session in line with its videos after sources were added or moved: `starts_at` is
 * the earliest recording, and a session with no videos left is deleted.
 */
export function settleSessions(tx: Tx): void {
	tx.run(sql`UPDATE sessions SET starts_at = (SELECT min(recorded_at) FROM sources WHERE session_id = sessions.id)
		WHERE EXISTS (SELECT 1 FROM sources WHERE session_id = sessions.id)`);
	tx.run(sql`DELETE FROM sessions WHERE id NOT IN (SELECT session_id FROM sources)`);
}
