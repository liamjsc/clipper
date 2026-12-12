import { asc, eq, sql } from 'drizzle-orm';
import { sessionDate } from '../sessions.ts';
import { sessions, sources, type Db } from './db/index.ts';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * The session a new recording joins. It is the session of the nearest video recorded on the same
 * day by the camera's clock, so a session whose date was corrected keeps that day's later videos.
 * With none, it is the first session dated that day, or a new one.
 */
export function sessionFor(tx: Tx, recordedAt: string): number {
	const date = sessionDate(recordedAt);
	const sibling = tx
		.select({ sessionId: sources.sessionId })
		.from(sources)
		.where(sql`date(${sources.recordedAt}, 'localtime', '-4 hours') = ${date}`)
		.orderBy(sql`abs(julianday(${sources.recordedAt}) - julianday(${recordedAt}))`)
		.get();
	if (sibling) return sibling.sessionId;
	const dated = tx.select({ id: sessions.id }).from(sessions).where(eq(sessions.date, date)).orderBy(asc(sessions.id)).get();
	return dated?.id ?? tx.insert(sessions).values({ date }).returning({ id: sessions.id }).get().id;
}

/** Deletes every session with no videos left. */
export function dropEmptySessions(tx: Tx): void {
	tx.run(sql`DELETE FROM sessions WHERE id NOT IN (SELECT session_id FROM sources)`);
}
