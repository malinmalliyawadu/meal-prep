import { sql } from 'drizzle-orm';
import type { Executor } from '../db';

/** Cooks, batches, meals and the rotation change each other, so only one change to them runs at a time. */
export const lockMeals = (tx: Executor) => tx.execute(sql`select pg_advisory_xact_lock(7261002)`);
