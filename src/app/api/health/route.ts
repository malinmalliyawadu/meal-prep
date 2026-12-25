import { sql } from 'drizzle-orm';
import { getDb } from '@/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await getDb().execute(sql`select 1`);
    return Response.json({ status: 'ok' });
  } catch (error) {
    console.error('Health check failed:', error instanceof Error ? error.message : error);
    return Response.json({ status: 'database unavailable' }, { status: 503 });
  }
}
