import { closeDb } from '../src/db';
import { ensureOwner } from '../src/lib/owner';

const { OWNER_EMAIL: email, OWNER_PASSWORD: password } = process.env;
if (!email || !password) {
  console.error('Set OWNER_EMAIL and OWNER_PASSWORD. See .env.example.');
  process.exit(1);
}
console.log(`Owner account: ${await ensureOwner({ email, password, reset: process.argv.includes('--reset') })}.`);
await closeDb();
