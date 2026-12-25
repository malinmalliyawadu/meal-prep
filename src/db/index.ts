import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as appSchema from './schema';
import * as authSchema from './auth-schema';

export const schema = { ...appSchema, ...authSchema };
export type Db = NodePgDatabase<typeof schema>;
/** A database or an open transaction. */
export type Executor = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

const store = globalThis as unknown as { mealPrepPool?: Pool; mealPrepDb?: Db };

/** Connects on first use, so building the app needs no database. */
export function getDb(): Db {
  if (!store.mealPrepDb) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is not set. See .env.example.');
    store.mealPrepPool = new Pool({ connectionString, max: 10, connectionTimeoutMillis: 5000 });
    store.mealPrepPool.on('error', (error) => console.error('Idle database connection failed:', error.message));
    store.mealPrepDb = drizzle(store.mealPrepPool, { schema });
  }
  return store.mealPrepDb;
}

export async function closeDb() {
  await store.mealPrepPool?.end();
  store.mealPrepPool = undefined;
  store.mealPrepDb = undefined;
}
