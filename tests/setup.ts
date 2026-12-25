import { Client } from 'pg';
import { afterAll } from 'vitest';
import { closeDb } from '../src/db';
import { runMigrations } from '../src/db/migrate';

const admin = process.env.TEST_POSTGRES_URL ?? 'postgres://localhost:5432/postgres';
const name = `meal_prep_test_${process.env.VITEST_POOL_ID ?? '1'}`;
const url = new URL(admin);
url.pathname = `/${name}`;

const client = new Client({ connectionString: admin });
await client.connect();
if (!(await client.query('select 1 from pg_database where datname = $1', [name])).rowCount) await client.query(`create database ${name}`);
await client.end();

process.env.DATABASE_URL = url.toString();
process.env.APP_URL = 'http://localhost:3000';
process.env.BETTER_AUTH_SECRET = 'test-only-secret-test-only-secret';
await runMigrations(url.toString());
afterAll(closeDb);
