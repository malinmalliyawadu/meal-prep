import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { getDb, type Executor } from '../db';
import { foodMeasures, foods, foodSources, ingredientFoods, ingredients, ingredientWeights, recipeIngredients, recipes } from '../db/schema';
import { COOKING_METHODS, cookingOf, type CookingMethod } from '../domain/cooking';
import { isWater, suggestFoods, type Confidence } from '../domain/food-match';
import { formWarning, usuallyWeighedAs, WEIGHED_AS, weigh, WEIGHT_UNITS, type Measure, type OwnWeight, type WeighedAmount, type WeighedAs, type WeightFood } from '../domain/food-weight';
import type { FoodSource } from '../domain/nutrients';
import { parse, ServiceError } from './errors';

type FoodCard = { id: string; source: FoodSource; sourceFoodId: string; name: string; otherNames: string; foodGroup: string; ediblePercent: number | null };
const foodCard = { id: foods.id, source: foods.source, sourceFoodId: foods.sourceFoodId, name: foods.name, otherNames: foods.otherNames, foodGroup: foods.foodGroup, ediblePercent: foods.ediblePercent };

/** confirmed: you chose it. suggested: our best guess, not used until you confirm it. left_out: not a food worth counting. */
export type MatchStatus = 'confirmed' | 'suggested' | 'none' | 'left_out';
export type Match = { status: MatchStatus; food: FoodCard | null; usdaFood: FoodCard | null; confidence: Confidence | null; weighedAs: WeighedAs };

/** Every current food, kept in memory until newer data is loaded. */
let catalogue: { version: string; nzfcd: FoodCard[]; usda_sr: FoodCard[] } | undefined;
async function loadCatalogue(db: Executor) {
  const sources = await db.select({ key: foodSources.key, importedAt: foodSources.importedAt }).from(foodSources).orderBy(asc(foodSources.key));
  const version = sources.map((source) => `${source.key} ${source.importedAt.toISOString()}`).join();
  if (catalogue?.version !== version) {
    const all = await db.select(foodCard).from(foods).where(isNull(foods.retiredAt));
    catalogue = { version, nzfcd: all.filter((food) => food.source === 'nzfcd'), usda_sr: all.filter((food) => food.source === 'usda_sr') };
  }
  return catalogue;
}

/** Foods for what you typed, likeliest first. */
export async function suggestNzFoods(name: string, db: Executor = getDb()) {
  return suggestFoods(name, (await loadCatalogue(db)).nzfcd).map(({ food }) => food);
}
const DRIED = /\b(?:dried|dehydrated|powder(?:ed)?)\b/i;
/** USDA foods to fill in vitamin K and weights for a food. "best" is empty when none is a good match. */
export async function suggestUsdaFoods(name: string, foodName: string, db: Executor = getDb()) {
  // Drying concentrates everything, so dried apple says little about an apple.
  const found = suggestFoods(name, (await loadCatalogue(db)).usda_sr, { source: 'usda_sr' }).filter(({ food }) => DRIED.test(food.name) === DRIED.test(foodName) || !DRIED.test(food.name));
  return { best: found[0] && found[0].confidence !== 'low' ? found[0].food : null, foods: found.map(({ food }) => food) };
}

type Key = { ingredientId: string; canned: boolean };
const keyOf = ({ ingredientId, canned }: Key) => `${ingredientId} ${canned}`;
const isCanned = (unit: string | null) => unit === 'can';

async function loadMatches(wanted: (Key & { name: string })[], db: Executor): Promise<Map<string, Match>> {
  const matches = new Map<string, Match>();
  if (!wanted.length) return matches;
  const usda = alias(foods, 'usda_food');
  const saved = await db.select({
    ingredientId: ingredientFoods.ingredientId, canned: ingredientFoods.canned, weighedAs: ingredientFoods.weighedAs, food: foodCard,
    usdaFood: { id: usda.id, source: usda.source, sourceFoodId: usda.sourceFoodId, name: usda.name, otherNames: usda.otherNames, foodGroup: usda.foodGroup, ediblePercent: usda.ediblePercent },
  }).from(ingredientFoods).leftJoin(foods, eq(foods.id, ingredientFoods.foodId)).leftJoin(usda, eq(usda.id, ingredientFoods.usdaFoodId))
    .where(inArray(ingredientFoods.ingredientId, [...new Set(wanted.map((item) => item.ingredientId))]));
  for (const { food, usdaFood, weighedAs, ...key } of saved) matches.set(keyOf(key), { status: food ? 'confirmed' : 'left_out', food, usdaFood, confidence: null, weighedAs });
  const { nzfcd, usda_sr } = await loadCatalogue(db);
  for (const item of wanted) {
    if (matches.has(keyOf(item))) continue;
    if (isWater(item.name)) { matches.set(keyOf(item), { status: 'left_out', food: null, usdaFood: null, confidence: null, weighedAs: 'ready' }); continue; }
    const [best] = suggestFoods(item.name, nzfcd, { canned: item.canned, limit: 1 });
    const [weights] = suggestFoods(item.name, usda_sr, { source: 'usda_sr', canned: item.canned, limit: 1 });
    matches.set(keyOf(item), {
      status: best ? 'suggested' : 'none', food: best?.food ?? null, usdaFood: weights && weights.confidence !== 'low' ? weights.food : null,
      confidence: best?.confidence ?? null, weighedAs: best ? usuallyWeighedAs(best.food) : 'ready',
    });
  }
  return matches;
}

async function loadMeasures(ids: string[], db: Executor) {
  const found = new Map<string, Measure[]>();
  if (!ids.length) return found;
  for (const { foodId, position: _, ...measure } of await db.select().from(foodMeasures).where(inArray(foodMeasures.foodId, ids)).orderBy(asc(foodMeasures.position))) found.set(foodId, [...(found.get(foodId) ?? []), measure]);
  return found;
}
async function loadOwnWeights(ids: string[], db: Executor) {
  const found = new Map<string, OwnWeight[]>();
  if (!ids.length) return found;
  for (const { ingredientId, unit, grams, guess } of await db.select().from(ingredientWeights).where(inArray(ingredientWeights.ingredientId, ids)).orderBy(asc(ingredientWeights.unit))) found.set(ingredientId, [...(found.get(ingredientId) ?? []), { unit, grams, guess }]);
  return found;
}

const lineColumns = {
  id: recipeIngredients.id, ingredientId: ingredients.id, name: ingredients.name, quantity: recipeIngredients.quantity, unit: recipeIngredients.unit, note: recipeIngredients.note, originalText: recipeIngredients.originalText,
  optional: recipeIngredients.optional, includeOptional: recipeIngredients.includeOptional, shareEaten: recipeIngredients.shareEaten, cookingMethod: recipeIngredients.cookingMethod,
};
type LineRow = { id: string; ingredientId: string; name: string; quantity: number | null; unit: (typeof recipeIngredients.$inferSelect)['unit']; note: string; originalText: string | null; optional: boolean; includeOptional: boolean; shareEaten: number; cookingMethod: CookingMethod | null };

async function weighLines<T extends LineRow>(rows: T[], db: Executor) {
  const lines = rows.map((row) => ({ ...row, canned: isCanned(row.unit) }));
  const matches = await loadMatches(lines, db);
  const foodIds = [...matches.values()].flatMap(({ food, usdaFood }) => [food?.id, usdaFood?.id].filter((id) => id !== undefined));
  const [measures, own] = [await loadMeasures([...new Set(foodIds)], db), await loadOwnWeights([...new Set(lines.map((line) => line.ingredientId))], db)];
  const withMeasures = (food: FoodCard): WeightFood => ({ ...food, measures: measures.get(food.id) ?? [] });
  return lines.map((line) => {
    const match = matches.get(keyOf(line))!;
    const weight: WeighedAmount | null = match.food && weigh(line, withMeasures(match.food), match.usdaFood && withMeasures(match.usdaFood), own.get(line.ingredientId) ?? [], match.weighedAs);
    const switchedOff = line.optional && !line.includeOptional;
    return {
      ...line, match, weight, cooking: match.food && cookingOf(match.food, line.cookingMethod, `${line.note} ${line.originalText ?? ''}`), warning: match.food && formWarning(line.name, line.note, match.food.name),
      /** Grams of the batch that get eaten. Empty when it cannot be worked out, or is switched off. */
      eatenGrams: weight?.grams == null || switchedOff ? null : (weight.grams * line.shareEaten) / 100,
      /** Only confirmed foods with a known weight are used for nutrition. */
      counted: match.status === 'confirmed' && weight?.grams != null && !switchedOff,
    };
  });
}

export type RecipeAmounts = Awaited<ReturnType<typeof getRecipeAmounts>>;
/** Each ingredient of a recipe as grams of a food, for the whole batch. */
export async function getRecipeAmounts(recipeId: string, db: Executor = getDb()) {
  const missing = new ServiceError('not_found', 'That recipe does not exist.');
  if (!z.uuid().safeParse(recipeId).success) throw missing;
  const [recipe] = await db.select({ id: recipes.id, name: recipes.name, servings: recipes.servings, colour: recipes.colour }).from(recipes).where(eq(recipes.id, recipeId));
  if (!recipe) throw missing;
  const rows = await db.select(lineColumns).from(recipeIngredients).innerJoin(ingredients, eq(ingredients.id, recipeIngredients.ingredientId)).where(eq(recipeIngredients.recipeId, recipeId)).orderBy(asc(recipeIngredients.position));
  return { ...recipe, lines: await weighLines(rows, db) };
}

/** Every ingredient in your recipes, once per form, with its food. Archived recipes are left out. */
export async function listIngredientMatches(db: Executor = getDb()) {
  const canned = sql<boolean>`coalesce(${recipeIngredients.unit} = 'can', false)`;
  const rows = await db.select({ ingredientId: ingredients.id, name: ingredients.name, canned, recipes: sql<number>`count(distinct ${recipes.id})::int` })
    .from(recipeIngredients).innerJoin(ingredients, eq(ingredients.id, recipeIngredients.ingredientId)).innerJoin(recipes, eq(recipes.id, recipeIngredients.recipeId))
    .where(isNull(recipes.archivedAt)).groupBy(ingredients.id, ingredients.name, canned).orderBy(asc(sql`lower(${ingredients.name})`), asc(canned));
  const matches = await loadMatches(rows, db);
  return rows.map((row) => ({ ...row, match: matches.get(keyOf(row))! }));
}

const keyInput = { ingredientId: z.uuid(), canned: z.boolean().default(false) };
export const matchInput = z.strictObject({
  ...keyInput,
  /** Empty leaves the ingredient out of nutrition. */
  foodId: z.uuid().nullable(),
  /** Keeps what is saved when not given. */
  usdaFoodId: z.uuid().nullable().optional(),
  weighedAs: z.enum(WEIGHED_AS).optional(),
});
const missingIngredient = () => new ServiceError('not_found', 'That ingredient does not exist.');

async function getIngredient(id: string, db: Executor) {
  if (!z.uuid().safeParse(id).success) throw missingIngredient();
  const [ingredient] = await db.select({ id: ingredients.id, name: ingredients.name }).from(ingredients).where(eq(ingredients.id, id));
  if (!ingredient) throw missingIngredient();
  return ingredient;
}

/** One ingredient with its food, other foods it could be, and every amount it is used in. */
export async function getIngredientMatch(input: { ingredientId: string; canned?: boolean }, db: Executor = getDb()) {
  const { id: ingredientId, name } = await getIngredient(input.ingredientId, db);
  const canned = input.canned ?? false;
  const { nzfcd, usda_sr } = await loadCatalogue(db);
  const match = (await loadMatches([{ ingredientId, canned, name }], db)).get(keyOf({ ingredientId, canned }))!;
  const rows = await db.select({ ...lineColumns, recipeId: recipes.id, recipeName: recipes.name }).from(recipeIngredients)
    .innerJoin(ingredients, eq(ingredients.id, recipeIngredients.ingredientId)).innerJoin(recipes, eq(recipes.id, recipeIngredients.recipeId))
    .where(and(eq(ingredients.id, ingredientId), isNull(recipes.archivedAt), sql`coalesce(${recipeIngredients.unit} = 'can', false) = ${canned}`)).orderBy(asc(sql`lower(${recipes.name})`), asc(recipeIngredients.position));
  return {
    ingredientId, name, canned, match,
    suggestions: suggestFoods(name, nzfcd, { canned }).map(({ food, confidence }) => ({ food, confidence })),
    usdaSuggestions: suggestFoods(name, usda_sr, { source: 'usda_sr', canned }).map(({ food, confidence }) => ({ food, confidence })),
    weights: (await loadOwnWeights([ingredientId], db)).get(ingredientId) ?? [],
    uses: await weighLines(rows, db),
  };
}

/** Remembers which food an ingredient is, for every recipe that uses it. */
export async function setIngredientMatch(input: z.input<typeof matchInput>, db: Executor = getDb()) {
  const { ingredientId, canned, foodId, usdaFoodId, weighedAs } = parse(matchInput, input);
  return db.transaction(async (tx) => {
    const { name } = await getIngredient(ingredientId, tx);
    const chosen = await tx.select(foodCard).from(foods).where(inArray(foods.id, [foodId, usdaFoodId].filter((id) => typeof id === 'string')));
    const food = chosen.find((item) => item.id === foodId);
    if (foodId && !food) throw new ServiceError('not_found', 'That food does not exist.');
    // USDA foods here hold vitamin K and weights only. As the main food they would leave everything else empty.
    if (food && food.source !== 'nzfcd') throw new ServiceError('invalid', 'Choose a food from the New Zealand database. USDA foods only fill in vitamin K and weights.');
    if (usdaFoodId && chosen.find((item) => item.id === usdaFoodId)?.source !== 'usda_sr') throw new ServiceError('invalid', 'Choose a USDA food for vitamin K and weights.');
    const read = async () => (await loadMatches([{ ingredientId, canned, name }], tx)).get(keyOf({ ingredientId, canned }))!;
    const before = await read();
    const changed = { foodId, updatedAt: new Date(), ...(usdaFoodId !== undefined && { usdaFoodId }), ...(weighedAs ? { weighedAs } : food && before.food?.id !== food.id ? { weighedAs: usuallyWeighedAs(food) } : {}) };
    await tx.insert(ingredientFoods).values({ ingredientId, canned, ...changed, weighedAs: weighedAs ?? (food ? usuallyWeighedAs(food) : 'ready') })
      .onConflictDoUpdate({ target: [ingredientFoods.ingredientId, ingredientFoods.canned], set: changed });
    return { name, before, after: await read() };
  });
}

/** Confirms a match, and shows what it does to each recipe. With no USDA food given, a new match takes the suggested one, as the site does. */
export async function confirmMatch(input: z.input<typeof matchInput>, db: Executor = getDb()) {
  const choice = parse(matchInput, input);
  return db.transaction(async (tx) => {
    const now = await getIngredientMatch(choice, tx);
    if (!now.uses.length && (await getIngredientMatch({ ...choice, canned: !choice.canned }, tx)).uses.length) throw new ServiceError('invalid', `canned: Your recipes only use ${now.name} ${choice.canned ? 'without a can' : 'from a can'}. Set canned to ${!choice.canned}.`);
    const isNew = now.match.status === 'suggested' || now.match.status === 'none';
    const { before } = await setIngredientMatch({ ...choice, usdaFoodId: choice.usdaFoodId === undefined && choice.foodId && isNew ? now.match.usdaFood?.id : choice.usdaFoodId }, tx);
    const { match: after, ...rest } = await getIngredientMatch(choice, tx);
    return { ...rest, before, after };
  });
}

export const weightInput = z.strictObject({
  ingredientId: z.uuid(), unit: z.enum(WEIGHT_UNITS),
  /** Empty goes back to the food databases' weight. */
  grams: z.number().positive('Use a weight above zero').max(100_000).nullable(),
  guess: z.boolean().default(false),
});
export async function setIngredientWeight(input: z.input<typeof weightInput>, db: Executor = getDb()) {
  const { ingredientId, unit, grams, guess } = parse(weightInput, input);
  return db.transaction(async (tx) => {
    await getIngredient(ingredientId, tx);
    const read = async () => (await loadOwnWeights([ingredientId], tx)).get(ingredientId) ?? [];
    const before = await read();
    if (grams === null) await tx.delete(ingredientWeights).where(and(eq(ingredientWeights.ingredientId, ingredientId), eq(ingredientWeights.unit, unit)));
    else await tx.insert(ingredientWeights).values({ ingredientId, unit, grams, guess }).onConflictDoUpdate({ target: [ingredientWeights.ingredientId, ingredientWeights.unit], set: { grams, guess, updatedAt: new Date() } });
    return { before, after: await read() };
  });
}

export const lineSettingsInput = z.strictObject({
  optional: z.boolean(), includeOptional: z.boolean(), shareEaten: z.number().min(0, 'Use 0 to 100').max(100, 'Use 0 to 100'),
  /** Empty goes back to the usual way for that food. */
  cookingMethod: z.enum(COOKING_METHODS).nullable(),
}).partial();
/** Settings that change what counts towards nutrition. The recipe itself stays the same. */
export async function setLineSettings(recipeId: string, lineId: string, input: z.input<typeof lineSettingsInput>, db: Executor = getDb()) {
  const changes = parse(lineSettingsInput, input);
  const missing = new ServiceError('not_found', 'That ingredient is no longer in the recipe. Reload the page.');
  if (!z.uuid().safeParse(recipeId).success || !z.uuid().safeParse(lineId).success) throw missing;
  return db.transaction(async (tx) => {
    const where = and(eq(recipeIngredients.id, lineId), eq(recipeIngredients.recipeId, recipeId));
    const read = async () => (await tx.select({ optional: recipeIngredients.optional, includeOptional: recipeIngredients.includeOptional, shareEaten: recipeIngredients.shareEaten, cookingMethod: recipeIngredients.cookingMethod }).from(recipeIngredients).where(where).for('update'))[0];
    const before = await read();
    if (!before) throw missing;
    if (Object.keys(changes).length) await tx.update(recipeIngredients).set(changes).where(where);
    return { before, after: (await read())! };
  });
}
