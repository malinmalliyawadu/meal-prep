import { gunzipSync } from 'node:zlib';
import { and, asc, eq, isNull, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Executor } from '../db';
import { foodMeasures, foodNutrients, foods, foodSources, retentionFactors } from '../db/schema';
import { matchKey, toNzName } from '../domain/ingredient-names';
import { FOOD_SOURCE_KEYS, FOOD_SOURCES, NUTRIENT_KEYS, NUTRIENTS, VALUE_KINDS } from '../domain/nutrients';
import { parse, ServiceError } from './errors';

/** Next.js holds at most 10 MB of an upload. The real file is under 1 MB. */
export const MAX_PACK_BYTES = 8_000_000;
const MAX_UNPACKED_BYTES = 80_000_000;

const amount = z.string().regex(/^\d{1,9}(\.\d{1,20})?$/);
const label = z.string().max(500);
const packInput = z.strictObject({
  format: z.literal(1),
  sources: z.array(z.strictObject({
    source: z.enum(FOOD_SOURCE_KEYS), release: z.string().min(1).max(100),
    foods: z.array(z.strictObject({
      id: z.string().min(1).max(40), name: z.string().min(1).max(500), otherNames: z.string().max(2000), group: z.string().min(1).max(100), ediblePercent: amount.nullable(),
      values: z.array(z.strictObject({ nutrient: z.enum(NUTRIENT_KEYS), amount, unit: z.string(), kind: z.enum(VALUE_KINDS), code: label })
        .refine((value) => value.unit === NUTRIENTS[value.nutrient].unit, 'Wrong unit')),
      measures: z.array(z.strictObject({ label, grams: amount.nullable(), density: amount.nullable() })),
    })).min(1).max(20_000),
    retention: z.array(z.strictObject({ classification: label, method: label, component: label, factor: amount })).max(20_000),
  })).min(1).max(FOOD_SOURCE_KEYS.length),
});
type PackSource = z.output<typeof packInput>['sources'][number];

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Loads a file made by "npm run food:pack". All of it is saved, or none of it. */
export async function importFoodData(file: Uint8Array, db: Executor = getDb()) {
  if (file.byteLength > MAX_PACK_BYTES) throw new ServiceError('invalid', 'That file is too big to be food data.');
  let content: unknown;
  try {
    content = JSON.parse(gunzipSync(file, { maxOutputLength: MAX_UNPACKED_BYTES }).toString('utf8'));
  } catch {
    throw new ServiceError('invalid', 'That is not a food data file. Choose food-data.json.gz, made by npm run food:pack.');
  }
  const pack = packInput.safeParse(content);
  if (!pack.success) {
    const [issue] = pack.error.issues;
    throw new ServiceError('invalid', `That food data file has a problem at ${issue!.path.join(' ')}: ${issue!.message}. Nothing was changed.`);
  }
  for (const { source, foods: list } of pack.data.sources) {
    if (new Set(list.map((food) => food.id)).size !== list.length) throw new ServiceError('invalid', `${FOOD_SOURCES[source].name} lists a food twice. Nothing was changed.`);
  }
  if (new Set(pack.data.sources.map((entry) => entry.source)).size !== pack.data.sources.length) throw new ServiceError('invalid', 'That file has the same source twice. Nothing was changed.');
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(7261003)`);
    for (const entry of pack.data.sources) await importSource(tx, entry);
  });
  return getFoodData(db);
}

async function importSource(tx: Executor, { source, release, foods: list, retention }: PackSource) {
  const now = new Date();
  await tx.insert(foodSources).values({ key: source, release, importedAt: now }).onConflictDoUpdate({ target: foodSources.key, set: { release, importedAt: now } });
  const json = (rows: unknown[]) => JSON.stringify(rows);

  await tx.execute(sql`
    insert into foods (source, source_food_id, release, name, other_names, food_group, edible_percent, search_text)
    select ${source}, id, ${release}, name, other_names, food_group, edible_percent, search_text
    from jsonb_to_recordset(${json(list.map((food) => ({ id: food.id, name: food.name, other_names: food.otherNames, food_group: food.group, edible_percent: food.ediblePercent, search_text: plain(`${food.name}; ${food.otherNames}`) })))}::jsonb)
      as row(id text, name text, other_names text, food_group text, edible_percent numeric, search_text text)
    on conflict (source, source_food_id) do update set release = excluded.release, name = excluded.name, other_names = excluded.other_names,
      food_group = excluded.food_group, edible_percent = excluded.edible_percent, search_text = excluded.search_text, retired_at = null`);
  // A food the new release drops keeps its values, so anything matched to it still works.
  await tx.update(foods).set({ retiredAt: now }).where(and(eq(foods.source, source), isNull(foods.retiredAt), notInArray(foods.sourceFoodId, sql`(select jsonb_array_elements_text(${json(list.map((food) => food.id))}::jsonb))`)));

  const current = sql`select id from foods where source = ${source} and retired_at is null`;
  await tx.execute(sql`delete from food_nutrients where food_id in (${current})`);
  await tx.execute(sql`delete from food_measures where food_id in (${current})`);
  await tx.execute(sql`
    insert into food_nutrients (food_id, nutrient, amount, unit, kind, source_code)
    select foods.id, row.nutrient, row.amount, row.unit, row.kind, row.code
    from jsonb_to_recordset(${json(list.flatMap((food) => food.values.map((value) => ({ food: food.id, ...value }))))}::jsonb)
      as row(food text, nutrient text, amount numeric, unit text, kind text, code text)
    join foods on foods.source = ${source} and foods.source_food_id = row.food`);
  await tx.execute(sql`
    insert into food_measures (food_id, position, label, grams, density)
    select foods.id, row.position, row.label, row.grams, row.density
    from jsonb_to_recordset(${json(list.flatMap((food) => food.measures.map((measure, position) => ({ food: food.id, position, ...measure }))))}::jsonb)
      as row(food text, position int, label text, grams numeric, density numeric)
    join foods on foods.source = ${source} and foods.source_food_id = row.food`);
  await tx.delete(retentionFactors).where(eq(retentionFactors.source, source));
  if (retention.length) await tx.execute(sql`
    insert into retention_factors (source, classification, method, component, factor)
    select ${source}, classification, method, component, factor
    from jsonb_to_recordset(${json(retention)}::jsonb) as row(classification text, method text, component text, factor numeric)`);
}

/** What is loaded, and how many foods have each nutrient. */
export async function getFoodData(db: Executor = getDb()) {
  const rows = await db.select({
    source: foodSources.key, release: foodSources.release, importedAt: foodSources.importedAt,
    foods: sql<number>`(select count(*)::int from foods food where food.source = "food_sources"."key" and food.retired_at is null)`,
  }).from(foodSources).orderBy(asc(foodSources.key));
  return rows.map((row) => ({ ...row, ...FOOD_SOURCES[row.source], release: row.release }));
}

export const foodSearchInput = z.strictObject({
  query: z.string().trim().min(1, 'Type a food to search for').max(100),
  /** USDA foods hold vitamin K only, so they are not offered unless asked for. */
  source: z.enum(FOOD_SOURCE_KEYS).default('nzfcd'),
  limit: z.int().min(1).max(50).default(20),
});

const card = { id: foods.id, source: foods.source, sourceFoodId: foods.sourceFoodId, release: foods.release, name: foods.name, otherNames: foods.otherNames, foodGroup: foods.foodGroup, ediblePercent: foods.ediblePercent };

export async function searchFoods(input: z.input<typeof foodSearchInput>, db: Executor = getDb()) {
  const { query, source, limit } = parse(foodSearchInput, input);
  const words = plain(toNzName(query)).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(matchKey);
  if (!words.length) return [];
  // Names start with the main thing, such as "Onion, bulb vegetable, raw". "\m" is the start of a word.
  const starts = sql.join(words.map((word) => sql`(${foods.searchText} ~ ${`^${word}`})::int`), sql` + `);
  return db.select(card).from(foods)
    .where(and(eq(foods.source, source), isNull(foods.retiredAt), ...words.map((word) => sql`${foods.searchText} ~ ${`\\m${word}`}`)))
    .orderBy(sql`${starts} desc`, sql`length(${foods.name})`, asc(foods.name)).limit(limit);
}

export async function getFood(id: string, db: Executor = getDb()) {
  const missing = new ServiceError('not_found', 'That food does not exist.');
  if (!z.uuid().safeParse(id).success) throw missing;
  const [food] = await db.select({ ...card, retiredAt: foods.retiredAt }).from(foods).where(eq(foods.id, id));
  if (!food) throw missing;
  const [values, measures] = await Promise.all([
    db.select({ nutrient: foodNutrients.nutrient, amount: foodNutrients.amount, unit: foodNutrients.unit, kind: foodNutrients.kind, sourceCode: foodNutrients.sourceCode }).from(foodNutrients).where(eq(foodNutrients.foodId, id)),
    db.select({ label: foodMeasures.label, grams: foodMeasures.grams, density: foodMeasures.density }).from(foodMeasures).where(eq(foodMeasures.foodId, id)).orderBy(asc(foodMeasures.position)),
  ]);
  const found = new Map(values.map((value) => [value.nutrient, value]));
  // Every nutrient is listed, so a missing one shows as missing.
  return { ...food, nutrients: NUTRIENT_KEYS.map((nutrient) => ({ nutrient, label: NUTRIENTS[nutrient].label, unit: NUTRIENTS[nutrient].unit, value: found.get(nutrient) ?? null })), measures };
}
