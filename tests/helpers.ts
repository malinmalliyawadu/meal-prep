import { sql } from 'drizzle-orm';
import { getDb } from '../src/db';

export async function emptyDatabase() {
  const db = getDb();
  const { rows } = await db.execute<{ tablename: string }>(sql`select tablename from pg_tables where schemaname = 'public'`);
  await db.execute(sql.raw(`truncate ${rows.map((row) => `"${row.tablename}"`).join(', ')} cascade`));
}
