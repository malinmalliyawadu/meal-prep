import { and, eq, inArray, or } from 'drizzle-orm';
import { getDb, type Executor } from '../db';
import { foodNutrients, retentionFactors } from '../db/schema';
import type { LossKey } from '../domain/cooking';
import { isWater } from '../domain/food-match';
import { NUTRIENT_KEYS, NUTRIENTS, type Nutrient } from '../domain/nutrients';
import { addUp, isSalty, type LineValue, type NutritionLine } from '../domain/nutrition';
import { getRecipeAmounts, type RecipeAmounts } from './ingredient-foods';

type AmountLine = RecipeAmounts['lines'][number];
const switchedOff = (line: AmountLine) => (line.optional && !line.includeOptional) || line.shareEaten === 0;
const lossKey = ({ classification, method }: LossKey) => `${classification}|${method}`;

/** Values of a food, with the USDA food filling in what it lacks. "kept" is the share left after cooking. */
export async function loadFoodValues(wanted: (string | null | undefined)[], db: Executor) {
  const ids = [...new Set(wanted.filter((id) => typeof id === 'string'))];
  const values = new Map<string, Map<Nutrient, Omit<LineValue, 'kept'>>>();
  if (ids.length) for (const row of await db.select({ foodId: foodNutrients.foodId, nutrient: foodNutrients.nutrient, amount: foodNutrients.amount, kind: foodNutrients.kind }).from(foodNutrients).where(inArray(foodNutrients.foodId, ids))) {
    if (!values.has(row.foodId)) values.set(row.foodId, new Map());
    values.get(row.foodId)!.set(row.nutrient, { amount: row.amount, kind: row.kind });
  }
  return (foodId: string | undefined, usdaFoodId: string | null | undefined, kept: (nutrient: Nutrient) => number = () => 1): NutritionLine['values'] => {
    const found: NutritionLine['values'] = {};
    for (const nutrient of NUTRIENT_KEYS) {
      const own = foodId && values.get(foodId)?.get(nutrient);
      // USDA fills in vitamin K when FOODfiles has no value it trusts.
      const value = own && own.kind !== 'uncertain' ? own : (usdaFoodId && values.get(usdaFoodId)?.get(nutrient)) || own;
      if (value) found[nutrient] = { ...value, kept: kept(nutrient) };
    }
    return found;
  };
}

/** The share of each nutrient left after cooking. With no published loss, such as for protein or vitamin D, all of it is counted. */
export async function loadLosses(wanted: (LossKey | null | undefined)[], db: Executor) {
  const losses = [...new Map(wanted.flatMap((loss) => (loss ? [[lossKey(loss), loss] as const] : []))).values()];
  const kept = new Map<string, number>();
  if (losses.length) for (const row of await db.select().from(retentionFactors).where(and(eq(retentionFactors.source, 'nzfcd'), or(...losses.map((loss) => and(eq(retentionFactors.classification, loss.classification), eq(retentionFactors.method, loss.method))))))) {
    kept.set(`${lossKey(row)}|${row.component}`, row.factor);
  }
  return (loss: LossKey | null | undefined) => (nutrient: Nutrient) => (loss && kept.get(`${lossKey(loss)}|${NUTRIENTS[nutrient].nzfcd}`)) ?? 1;
}

async function loadValues(lines: AmountLine[], db: Executor) {
  const [valuesOf, keptFor] = [await loadFoodValues(lines.flatMap(({ match }) => [match.food?.id, match.usdaFood?.id]), db), await loadLosses(lines.map(({ cooking }) => cooking?.loss), db)];
  return ({ match, cooking }: AmountLine) => valuesOf(match.food?.id, match.usdaFood?.id, keptFor(cooking?.loss));
}

/** A recipe's ingredients with grams and values, for the whole batch. */
export async function getRecipeLines(recipeId: string, db: Executor = getDb()) {
  const recipe = await getRecipeAmounts(recipeId, db);
  const valuesOf = await loadValues(recipe.lines.filter((line) => line.match.status === 'confirmed'), db);
  const lines: NutritionLine[] = recipe.lines.map((line) => ({
    id: line.id, name: line.name, counted: line.counted, grams: line.eatenGrams,
    matters: line.match.status !== 'left_out' && !switchedOff(line), values: line.match.status === 'confirmed' ? valuesOf(line) : {},
  }));
  // Salt weighs almost nothing, so coverage alone would not show that it is missing.
  const unmeasuredSalt = recipe.lines.filter((line) => !line.counted && !switchedOff(line) && isSalty(line.name)).map((line) => line.name);
  return { recipe, lines, unmeasuredSalt };
}

export type RecipeNutrition = Awaited<ReturnType<typeof getRecipeNutrition>>;
/** Nutrients in one portion, how much of each figure is based on confirmed foods, and what it mostly comes from. */
export async function getRecipeNutrition(recipeId: string, db: Executor = getDb()) {
  const { recipe, lines, unmeasuredSalt } = await getRecipeLines(recipeId, db);
  const matters = lines.filter((line) => line.matters);
  const used = recipe.lines.filter((line) => line.counted && !switchedOff(line));
  return {
    recipeId: recipe.id, name: recipe.name, servings: recipe.servings,
    ingredients: { counted: used.length, total: matters.length },
    notCounted: matters.filter((line) => !line.counted).map((line) => line.name),
    leftOut: recipe.lines.filter((line) => line.match.status === 'left_out' && !isWater(line.name)).map((line) => line.name),
    guessedWeights: used.filter((line) => line.weight?.grams != null && line.weight.guess).map((line) => line.name),
    assumedCooking: used.filter((line) => line.cooking?.assumed).map((line) => line.name),
    foods: used.map((line) => ({ ingredient: line.name, grams: line.eatenGrams!, source: line.match.food!.source, foodId: line.match.food!.sourceFoodId, food: line.match.food!.name, cooking: line.cooking!.from, usdaFoodId: line.match.usdaFood?.sourceFoodId ?? null })),
    nutrients: addUp(lines, recipe.servings, unmeasuredSalt),
  };
}
