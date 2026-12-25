import { closeDb, getDb } from '../src/db';
import { seed } from '../src/db/seed';

console.log((await seed(getDb())) ? 'Added the five starting recipes.' : 'Recipes already exist, so nothing was added.');
await closeDb();
