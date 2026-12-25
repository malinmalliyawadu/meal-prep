import { and, asc, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Executor } from '../db';
import { ingredients, recipeIngredients, recipes, recipeSteps } from '../db/schema';
import { AISLES, COLOUR_KEYS, RECIPE_STATUSES } from '../domain/constants';
import { saysOptional } from '../domain/food-match';
import { matchKey, toNzName } from '../domain/ingredient-names';
import { INPUT_UNITS, toMetric } from '../domain/units';
import { cookStatsQuery, getCookStats } from './cook-log';
import { parse, ServiceError } from './errors';
import { assertNotPlanned } from './rotation';

const httpUrl = z.url({ protocol: /^https?$/, error: 'Use a full web address starting with http:// or https://' }).max(2000);

export const ingredientInput = z.strictObject({
  name: z.string().trim().min(1, 'Name the ingredient').max(200),
  quantity: z.number().positive('Use a quantity above zero, or leave it empty').max(100_000).nullish(),
  unit: z.enum(INPUT_UNITS).nullish(),
  note: z.string().trim().max(300).optional(),
  aisle: z.enum(AISLES).optional(),
  pantryStaple: z.boolean().optional(),
  originalText: z.string().trim().max(500).nullish(),
});

const recipeFields = {
  name: z.string().trim().min(1, 'Name the recipe').max(200),
  sourceUrl: httpUrl.nullable(),
  servings: z.int('Use a whole number').min(1).max(100),
  proteinPerPortion: z.number().min(0).max(300).nullable(),
  tweaks: z.string().trim().max(5000),
  tags: z.array(z.string().trim().toLowerCase().min(1).max(40)).max(20).transform((tags) => [...new Set(tags)]),
  colour: z.enum(COLOUR_KEYS),
  status: z.enum(RECIPE_STATUSES),
  ingredients: z.array(ingredientInput).max(100),
  steps: z.array(z.string().trim().min(1, 'Write the step or remove it').max(4000)).max(100),
};

export const newRecipeInput = z.strictObject(recipeFields).partial().required({ name: true, servings: true });
/** Archiving hides a recipe without losing it. Nothing in this app deletes one. */
export const recipeChangesInput = z.strictObject({ ...recipeFields, archived: z.boolean() }).partial();
export const searchInput = z.strictObject({
  query: z.string().trim().max(200).optional(),
  tag: z.string().trim().toLowerCase().max(40).optional(),
  status: z.enum(RECIPE_STATUSES).optional(),
  archived: z.boolean().default(false),
  limit: z.int().min(1).max(200).default(100),
});
export type NewRecipe = z.input<typeof newRecipeInput>;
export type RecipeChanges = z.input<typeof recipeChangesInput>;
export type Recipe = Awaited<ReturnType<typeof getRecipe>>;
export type RecipeSummary = Awaited<ReturnType<typeof searchRecipes>>[number];

const uuid = z.uuid();
const missing = () => new ServiceError('not_found', 'That recipe does not exist.');

export async function getRecipe(id: string, db: Executor = getDb()) {
  if (!uuid.safeParse(id).success) throw missing();
  const [recipe] = await db.select().from(recipes).where(eq(recipes.id, id));
  if (!recipe) throw missing();
  const lines = await db.select({
    ingredientId: ingredients.id, name: ingredients.name, aisle: ingredients.aisle, pantryStaple: ingredients.pantryStaple,
    quantity: recipeIngredients.quantity, unit: recipeIngredients.unit, note: recipeIngredients.note, originalText: recipeIngredients.originalText,
  }).from(recipeIngredients).innerJoin(ingredients, eq(ingredients.id, recipeIngredients.ingredientId))
    .where(eq(recipeIngredients.recipeId, id)).orderBy(asc(recipeIngredients.position));
  const steps = await db.select({ text: recipeSteps.text }).from(recipeSteps)
    .where(eq(recipeSteps.recipeId, id)).orderBy(asc(recipeSteps.position));
  return { ...recipe, ...(await getCookStats(id, db)), ingredients: lines, steps: steps.map((step) => step.text) };
}

export async function searchRecipes(input: z.input<typeof searchInput> = {}, db: Executor = getDb()) {
  const { query, tag, status, archived, limit } = parse(searchInput, input);
  const where: (SQL | undefined)[] = [archived ? isNotNull(recipes.archivedAt) : isNull(recipes.archivedAt)];
  if (status) where.push(eq(recipes.status, status));
  if (tag) where.push(sql`${tag} = any(${recipes.tags})`);
  if (query) {
    const like = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;
    const pattern = like(query);
    // Searching "cilantro" also finds recipes saved with "Coriander".
    const nzPattern = like(toNzName(query));
    where.push(sql`(${recipes.name} ilike ${pattern} or array_to_string(${recipes.tags}, ' ') ilike ${pattern} or exists (
      select 1 from ${recipeIngredients} join ${ingredients} on ${ingredients.id} = ${recipeIngredients.ingredientId}
      where ${recipeIngredients.recipeId} = ${recipes.id} and (${ingredients.name} ilike ${pattern} or ${ingredients.name} ilike ${nzPattern})))`);
  }
  const cooks = cookStatsQuery(db);
  return db.select({
    id: recipes.id, name: recipes.name, sourceUrl: recipes.sourceUrl, servings: recipes.servings,
    proteinPerPortion: recipes.proteinPerPortion, tags: recipes.tags, colour: recipes.colour, status: recipes.status, archivedAt: recipes.archivedAt,
    // Written out because Drizzle drops table names from columns in a select list.
    ingredientCount: sql<number>`(select count(*)::int from recipe_ingredients line where line.recipe_id = "recipes"."id")`,
    timesMade: sql<number>`coalesce(${cooks.timesMade}, 0)`, lastMade: cooks.lastMade, lastMadeNote: cooks.lastMadeNote, lastRating: cooks.lastRating,
  }).from(recipes).leftJoin(cooks, eq(cooks.recipeId, recipes.id)).where(and(...where)).orderBy(asc(sql`lower(${recipes.name})`)).limit(limit);
}

export async function addRecipe(input: NewRecipe, db: Executor = getDb()) {
  const { ingredients: lines = [], steps = [], ...fields } = parse(newRecipeInput, input);
  return db.transaction(async (tx) => {
    const colour = fields.colour ?? (await leastUsedColour(tx));
    const [created] = await tx.insert(recipes).values({ ...fields, colour }).returning({ id: recipes.id });
    await saveIngredients(tx, created!.id, lines);
    await saveSteps(tx, created!.id, steps);
    return getRecipe(created!.id, tx);
  });
}

/** Changes only the fields given. A given ingredient or step list replaces the whole list. */
export async function updateRecipe(id: string, input: RecipeChanges, db: Executor = getDb()) {
  const { ingredients: lines, steps, archived, ...fields } = parse(recipeChangesInput, input);
  return change(id, db, async (tx) => {
    if (fields.status === 'draft' || archived) await assertNotPlanned(id, tx);
    const archivedAt = archived ? sql`coalesce(${recipes.archivedAt}, now())` : null;
    await tx.update(recipes).set({ ...fields, ...(archived !== undefined && { archivedAt }), updatedAt: new Date() }).where(eq(recipes.id, id));
    if (lines) await saveIngredients(tx, id, lines);
    if (steps) await saveSteps(tx, id, steps);
  });
}

export const setRecipeArchived = (id: string, archived: boolean, db: Executor = getDb()) => updateRecipe(id, { archived }, db);

export async function listIngredients(db: Executor = getDb()) {
  return db.select({ name: ingredients.name, aisle: ingredients.aisle, pantryStaple: ingredients.pantryStaple })
    .from(ingredients).orderBy(asc(ingredients.name));
}

async function change(id: string, db: Executor, apply: (tx: Executor) => Promise<void>) {
  if (!uuid.safeParse(id).success) throw missing();
  return db.transaction(async (tx) => {
    await tx.select({ id: recipes.id }).from(recipes).where(eq(recipes.id, id)).for('update');
    const before = await getRecipe(id, tx);
    await apply(tx);
    return { before, after: await getRecipe(id, tx) };
  });
}

async function saveSteps(tx: Executor, recipeId: string, steps: string[]) {
  await tx.delete(recipeSteps).where(eq(recipeSteps.recipeId, recipeId));
  if (steps.length) await tx.insert(recipeSteps).values(steps.map((text, position) => ({ recipeId, position, text })));
}

async function saveIngredients(tx: Executor, recipeId: string, lines: z.output<typeof ingredientInput>[]) {
  const old = await tx.select().from(recipeIngredients).where(eq(recipeIngredients.recipeId, recipeId)).orderBy(asc(recipeIngredients.position));
  await tx.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, recipeId));
  if (!lines.length) return;
  const ids = await findOrCreateIngredients(tx, lines);
  await tx.insert(recipeIngredients).values(lines.map((line, position) => {
    const ingredientId = ids[position]!;
    const next = { recipeId, position, ingredientId, note: line.note ?? '', originalText: line.originalText ?? null, ...toMetric(line.quantity ?? null, line.unit ?? null) };
    const optional = saysOptional(line.name, next.note, next.originalText);
    // Saving a recipe rewrites its lines. The same ingredient keeps its id and its nutrition settings.
    const index = old.findIndex((row) => row.ingredientId === ingredientId);
    if (index < 0) return { ...next, optional };
    const [kept] = old.splice(index, 1);
    const said = saysOptional(kept!.note, kept!.originalText);
    return { ...next, id: kept!.id, optional: said === optional ? kept!.optional : optional, includeOptional: kept!.includeOptional, shareEaten: kept!.shareEaten, cookingMethod: kept!.cookingMethod };
  }));
}

/** Returns one ingredient id per line. An aisle or staple flag given here updates that ingredient everywhere. */
async function findOrCreateIngredients(tx: Executor, lines: z.output<typeof ingredientInput>[]) {
  const wanted = new Map<string, { name: string; aisle?: (typeof AISLES)[number]; pantryStaple?: boolean }>();
  const keys = lines.map((line) => {
    const name = toNzName(line.name);
    const key = matchKey(name);
    const known = wanted.get(key);
    wanted.set(key, { name: known?.name ?? name, aisle: line.aisle ?? known?.aisle, pantryStaple: line.pantryStaple ?? known?.pantryStaple });
    return key;
  });

  const all = [...wanted.keys()].sort();
  const byKey = new Map<string, string>();
  const list = sql`array[${sql.join(all.map((key) => sql`${key}`), sql`, `)}]::text[]`;
  const aliased = await tx.select({ id: ingredients.id, aliases: ingredients.aliases }).from(ingredients).where(sql`${ingredients.aliases} && ${list}`);
  for (const row of aliased) for (const alias of row.aliases) if (wanted.has(alias)) byKey.set(alias, row.id);

  const fresh = all.filter((key) => !byKey.has(key));
  if (fresh.length) {
    await tx.insert(ingredients).values(fresh.map((key) => {
      const { name, aisle, pantryStaple } = wanted.get(key)!;
      return { matchKey: key, name, aisle, pantryStaple };
    })).onConflictDoNothing({ target: ingredients.matchKey });
    for (const row of await tx.select({ id: ingredients.id, key: ingredients.matchKey }).from(ingredients).where(inArray(ingredients.matchKey, fresh))) byKey.set(row.key, row.id);
  }
  for (const key of all) {
    const { aisle, pantryStaple } = wanted.get(key)!;
    if (aisle !== undefined || pantryStaple !== undefined) await tx.update(ingredients).set({ aisle, pantryStaple }).where(eq(ingredients.id, byKey.get(key)!));
  }
  return keys.map((key) => byKey.get(key)!);
}

async function leastUsedColour(tx: Executor) {
  const used = await tx.select({ colour: recipes.colour, count: sql<number>`count(*)::int` }).from(recipes).where(isNull(recipes.archivedAt)).groupBy(recipes.colour);
  const counts = new Map(used.map((row) => [row.colour, row.count]));
  return COLOUR_KEYS.reduce((best, key) => ((counts.get(key) ?? 0) < (counts.get(best) ?? 0) ? key : best));
}
