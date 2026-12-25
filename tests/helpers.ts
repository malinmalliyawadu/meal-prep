import { sql } from 'drizzle-orm';
import { getDb } from '../src/db';

/** Official targets stay, because a migration fills them in. */
export async function emptyDatabase() {
  const db = getDb();
  const { rows } = await db.execute<{ tablename: string }>(sql`select tablename from pg_tables where schemaname = 'public' and tablename <> 'nutrient_targets'`);
  await db.execute(sql.raw(`truncate ${rows.map((row) => `"${row.tablename}"`).join(', ')} cascade`));
}
