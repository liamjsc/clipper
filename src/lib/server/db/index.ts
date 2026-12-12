import { library, type Db } from '../library.ts';

export type { Db };

/** The open library's database. Call it per use: switching libraries replaces it. */
export const db = (): Db => library().db;
export * from './schema.ts';
