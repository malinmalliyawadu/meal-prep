import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from 'pg';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate';
import { addDays, todayInNz, weekStart } from '../src/domain/dates';

/** Its own database, taken to the last migration before batches, then filled in like a used site. */
const name = `meal_prep_test_migration_${process.env.VITEST_POOL_ID ?? '1'}`;
const url = new URL(process.env.DATABASE_URL!);
url.pathname = `/${name}`;
let folder: string;
let db: Client;
const admin = async (sql: string) => { const client = new Client({ connectionString: process.env.DATABASE_URL }); await client.connect(); await client.query(sql); await client.end(); };

beforeEach(async () => {
  await admin(`drop database if exists ${name}`);
  await admin(`create database ${name}`);
  folder = await mkdtemp(join(tmpdir(), 'meal-prep-'));
  await cp('./drizzle', folder, { recursive: true });
  const journal = JSON.parse(await readFile('./drizzle/meta/_journal.json', 'utf8'));
  await writeFile(join(folder, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: journal.entries.filter(({ idx }: { idx: number }) => idx <= 9) }));
  await runMigrations(url.toString(), folder);
  db = new Client({ connectionString: url.toString() });
  await db.connect();
});
afterEach(async () => { await db.end(); await rm(folder, { recursive: true }); await admin(`drop database ${name}`); });

const monday = weekStart(todayInNz());
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const KEPT = ['recipes', 'recipe_steps', 'ingredients', 'recipe_ingredients', 'cook_logs', 'ingredient_foods', 'ingredient_weights', 'foods', 'food_nutrients', 'regular_foods', 'supplements', 'supplement_nutrients', 'shopping_lists', 'shopping_list_batches', 'shopping_list_items'];
const everything = async () => {
  const rows: Record<string, unknown[]> = {};
  for (const table of KEPT) rows[table] = (await db.query(`select to_jsonb(t) as row from ${table} t order by to_jsonb(t)::text`)).rows;
  return rows;
};
const order = async () => (await db.query('select r.name from rotation_slots s join recipes r on r.id = s.recipe_id order by s.position')).rows.map((row) => row.name);

async function fill({ anchorWeek = monday, anchor = 0 } = {}) {
  for (const [i, dish] of ['A', 'B', 'C', 'D'].entries()) {
    await db.query(`insert into recipes (id, name, servings, colour) values ($1, $2, 4, 'tomato')`, [id(i + 1), dish]);
    await db.query('insert into rotation_slots (id, position, recipe_id) values ($1, $2, $1)', [id(i + 1), i]);
  }
  await db.query('insert into rotation_state (anchor_week, anchor_slot_id) values ($1, $2)', [anchorWeek, id(anchor + 1)]);
}

it('keeps recipes, cooks, ratings, matches, supplements and shopping lists exactly', async () => {
  await fill();
  await db.query(`
    insert into recipe_steps (recipe_id, position, text) values ('${id(1)}', 0, 'Cook it');
    insert into ingredients (id, name, match_key, aisle) values ('${id(9)}', 'Rice', 'rice', 'pantry');
    insert into recipe_ingredients (recipe_id, ingredient_id, position, quantity, unit) values ('${id(1)}', '${id(9)}', 0, 200, 'g');
    insert into cook_logs (recipe_id, cooked_on, date_note, rating, notes, portions) values ('${id(1)}', '2026-12-01', '', 'love', 'More lime', 4), ('${id(1)}', '2026-12-01', '', 'ok', '', null), ('${id(2)}', null, 'December', 'good', '', null);
    insert into food_sources (key, release) values ('nzfcd', 'one');
    insert into foods (id, source, source_food_id, name, release, food_group, search_text) values ('${id(8)}', 'nzfcd', 'R1', 'Rice, white', 'one', 'Cereals', 'rice white');
    insert into food_nutrients (food_id, nutrient, amount, unit, kind) values ('${id(8)}', 'iron', 0.5, 'mg', 'value');
    insert into ingredient_foods (ingredient_id, food_id) values ('${id(9)}', '${id(8)}');
    insert into regular_foods (food_id, quantity, measure_grams, times_per_week) values ('${id(8)}', 100, 1, 7);
    insert into supplements (id, name, times_per_week) values ('${id(7)}', 'Iron', 7);
    insert into supplement_nutrients (supplement_id, position, nutrient, amount, unit) values ('${id(7)}', 0, 'iron', 5, 'mg');
    insert into shopping_lists (id, name) values ('${id(6)}', 'Shop');
    insert into shopping_list_batches (list_id, recipe_id, portions) values ('${id(6)}', '${id(1)}', 4);
    insert into shopping_list_items (list_id, position, name, aisle) values ('${id(6)}', 0, 'Rice', 'pantry');
    insert into nutrition_profile (date_of_birth, sex, protein_target, meal_share, meals_per_day, covers_most) values ('1990-01-01', 'male', 140, 40, 1.5, true);`);
  const before = await everything();
  for (const table of KEPT.filter((table) => table !== 'ingredient_weights')) expect(before[table], table).not.toHaveLength(0);
  await runMigrations(url.toString());
  expect(await everything()).toEqual(before);
  expect((await db.query('select protein_target::float, meal_share::float, covers_most from nutrition_profile')).rows).toEqual([{ protein_target: 140, meal_share: 40, covers_most: true }]);
  expect((await db.query('select * from batches')).rows).toEqual([]);
});

it('starts the rotation with this week’s recipe', async () => {
  // Three weeks on from B, with one week skipped, is D.
  await fill({ anchorWeek: addDays(monday, -21), anchor: 1 });
  await db.query(`insert into rotation_overrides (week_start, kind) values ($1, 'skip')`, [addDays(monday, -7)]);
  await runMigrations(url.toString());
  expect(await order()).toEqual(['D', 'A', 'B', 'C']);
});
it('starts with the one after when this week’s was swapped', async () => {
  await fill();
  await db.query(`insert into rotation_overrides (week_start, kind, recipe_id) values ($1, 'swap', $2)`, [monday, id(4)]);
  await runMigrations(url.toString());
  expect(await order()).toEqual(['B', 'C', 'D', 'A']);
});
it('starts with the one after when this week’s was cooked, going round at the end', async () => {
  await fill({ anchor: 3 });
  await db.query('insert into cook_logs (recipe_id, cooked_on) values ($1, $2)', [id(4), todayInNz()]);
  await runMigrations(url.toString());
  expect(await order()).toEqual(['A', 'B', 'C', 'D']);
});
it('keeps an order that had not started, and an empty one', async () => {
  await fill({ anchorWeek: addDays(monday, 14), anchor: 2 });
  await runMigrations(url.toString());
  expect(await order()).toEqual(['C', 'D', 'A', 'B']);
});
