import { eq, sql } from 'drizzle-orm';
import { sessionDate } from '../sessions.ts';
import { sessions, type Db } from './db/index.ts';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** The session of the day a recording was made, created if the library has none for that day yet. */
export function sessionFor(tx: Tx, recordedAt: string): number {
	const date = sessionDate(recordedAt);
	tx.insert(sessions).values({ date }).onConflictDoNothing().run();
	return tx.select({ id: sessions.id }).from(sessions).where(eq(sessions.date, date)).get()!.id;
}

/** Deletes every session with no videos left. */
export function dropEmptySessions(tx: Tx): void {
	tx.run(sql`DELETE FROM sessions WHERE id NOT IN (SELECT session_id FROM sources)`);
}
