import { runMigrations } from '../src/db/migrate';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set. See .env.example.');
await runMigrations(process.env.DATABASE_URL);
console.log('Database is up to date.');
