import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Executor } from '../db';
import { foods } from '../db/schema';
import { DEFAULT_MEALS_PER_DAY } from '../domain/constants';
import { cookingOf } from '../domain/cooking';
import { FOOD_IDEAS, pickIdeas, POOR_CALCIUM, TIMES_A_WEEK, type Idea } from '../domain/food-ideas';
import { compareDay, compareMeal, sortGaps, type Gap } from '../domain/gaps';
import type { Nutrient } from '../domain/nutrients';
import { addUp, bestCoverage, ENOUGH, knownAmount, NUTRITION_ROWS, type NutrientTotal, type NutritionLine } from '../domain/nutrition';
import { plantOf } from '../domain/plants';
import { overLimits } from '../domain/supplements';
import { getRestOfDiet } from './diet';
import { parse } from './errors';
import { getRecipeLines, loadFoodValues, loadLosses } from './nutrition';
import { getRotation } from './rotation';
import { getMyTargets } from './targets';

export const PERIODS = ['week', 'rotation'] as const;
export type Period = (typeof PERIODS)[number];
type Batch = { recipe: { id: string; name: string }; portions: number };
type LoadedBatch = Batch & Awaited<ReturnType<typeof getRecipeLines>>;

/** "Cheese" from "Cheese, Cheddar, Tasty, composite", and "Almond" from "Nut, almond, raw". */
export function plainName(name: string): string {
  const [first = name, second] = name.split(',').map((part) => part.trim());
  return second && /^(?:nut|seed|juice|oil|spread|herb|spice)$/i.test(first) ? second : first;
}

/** Onion in three recipes is one line. */
function joinContributors(total: NutrientTotal): NutrientTotal {
  const joined = new Map<string, NutrientTotal['contributors'][number]>();
  for (const item of total.contributors) {
    const key = item.name.toLowerCase();
    const same = joined.get(key);
    joined.set(key, same ? { ...same, amount: same.amount + item.amount, share: same.share + item.share } : item);
  }
  return { ...total, contributors: [...joined.values()].sort((a, b) => b.amount - a.amount) };
}

export type AverageDay = Awaited<ReturnType<typeof getAverageDay>>;
/**
 * An average day across this week, or once through the rotation: the average portion, times the prepped meals you eat a day, plus regular foods and supplements.
 * How many portions a batch makes only sets its weight in that average.
 * Until you say your regular foods cover most of what you eat, it is an average meal instead, and nothing is called likely low.
 */
export async function getAverageDay(input: { period: Period }, db: Executor = getDb()) {
  const { period } = parse(z.strictObject({ period: z.enum(PERIODS) }), input);
  const [rotation, diet, mine] = [await getRotation({ weeks: 1 }, db), await getRestOfDiet(db), await getMyTargets(db)];
  const now = rotation.weeks[0]!;
  const planned: Batch[] = period === 'rotation' ? rotation.order : now.recipe ? [{ recipe: now.recipe, portions: now.portions }] : [];
  const weeks = period === 'rotation' ? Math.max(1, planned.length) : 1;
  const batches: LoadedBatch[] = [];
  for (const { recipe, portions } of planned) batches.push({ portions, ...(await getRecipeLines(recipe.id, db)) });

  const basis = mine?.coversMost ? 'day' as const : 'meal' as const;
  const portions = batches.reduce((sum, batch) => sum + batch.portions, 0);
  const empty = batches.filter(({ lines }) => !lines.some(({ matters }) => matters));
  // A recipe with no ingredients is food we know nothing about, so it lowers every coverage.
  const known = portions ? 1 - empty.reduce((sum, batch) => sum + batch.portions, 0) / portions : 1;
  const mealsPerDay = mine?.mealsPerDay ?? DEFAULT_MEALS_PER_DAY;
  /** How many meals, or days of meals, the batches make. Every figure is divided by one of these. */
  const meals = Math.max(1, portions);
  const days = meals / mealsPerDay;
  const over = (parts: number) => batches.flatMap(({ recipe, portions: made, lines }, index) => lines.map((line): NutritionLine => ({ ...line, id: `${index} ${line.id}`, grams: line.grams === null ? null : (line.grams * made) / recipe.servings / parts })));
  const dayLines = [...over(days), ...diet.lines.map((line) => ({ ...line, name: plainName(line.name) }))];
  const shown = basis === 'day' ? dayLines : over(meals);
  const totals = addUp(shown, 1, batches.flatMap(({ unmeasuredSalt }) => unmeasuredSalt)).map((total) => {
    const coverage = total.coverage * known;
    return joinContributors({ ...total, coverage, enough: total.enough && coverage >= ENOUGH - 1e-9 });
  });

  const targets = mine?.targets ?? [];
  const supplements = diet.averageDay.supplements;
  const gaps = sortGaps(totals.flatMap((total) => {
    const target = targets.find(({ nutrient }) => nutrient === total.key);
    return target ? [basis === 'day' ? compareDay(total, supplements[total.key] ?? 0, target) : compareMeal(total, target, mine!.mealShare)] : [];
  }));
  const limitsWith = (extra: (nutrient: Nutrient) => number) => overLimits(targets, (nutrient) => knownAmount(dayLines, nutrient) + extra(nutrient), diet.doses);
  const limits = limitsWith(() => 0);
  const wanting = gaps.filter((gap) => (basis === 'day' ? gap.status === 'likely_low' || gap.status === 'below_yours' : gap.status === 'on_track' && !gap.most && gap.percent < 100));
  const ideas = await findIdeas({ wanting, batches, per: basis === 'day' ? days : meals, eatenToo: basis === 'day', have: new Set(diet.foods.map(({ food }) => food.sourceFoodId)), dayScale: basis === 'day' ? 1 : mealsPerDay, limits, limitsWith }, db);
  return {
    period, basis, weeks, week: now, startsOn: rotation.startsOn, mealShare: mine?.mealShare ?? null, mealsPerDay, who: mine && { age: mine.age, sex: mine.sex },
    batches: batches.map(({ recipe, portions: made }) => ({ recipeId: recipe.id, name: recipe.name, portions: made })), emptyRecipes: [...new Set(empty.map(({ recipe }) => recipe.name))],
    regular: { foods: diet.foods.length, supplements: diet.supplements.length },
    coverage: bestCoverage(totals), gaps: gaps.map((gap) => ({ ...gap, ideas: ideas.get(gap.key) ?? [] })), others: totals.filter(({ key }) => !targets.some(({ nutrient }) => nutrient === key)),
    limits, plants: countPlants(batches, diet),
    /** Every food the figures come from. */
    foodsUsed: [
      ...batches.flatMap(({ recipe }) => recipe.lines.flatMap((line) => (line.counted && line.shareEaten > 0 ? [{ name: line.name, food: line.match.food!, usdaFood: line.match.usdaFood }] : []))),
      ...(basis === 'day' ? diet.foods.map(({ food, usdaFood }) => ({ name: plainName(food.name), food, usdaFood })) : []),
    ].map(({ name, food, usdaFood }) => ({ name, food: food.name, source: food.source, foodId: food.sourceFoodId, usdaFoodId: usdaFood?.sourceFoodId ?? null })),
  };
}

/** Makes a change, then lists the limits an average day across the rotation is over. If the check fails, the change is undone. */
export async function withLimits<T extends object>(change: (db: Executor) => Promise<T>, db: Executor = getDb()) {
  return db.transaction(async (tx) => {
    const changed = await change(tx);
    const { limits, who } = await getAverageDay({ period: 'rotation' }, tx);
    return { ...changed, limits, limitsKnown: who !== null };
  });
}

type Search = {
  wanting: Gap[]; batches: LoadedBatch[];
  /** What a batch's grams are divided by to give the figures shown. */
  per: number;
  eatenToo: boolean;
  /** Regular foods you already eat, which are not news. */
  have: Set<string>;
  /** Turns a figure shown into a day's, for checking limits. */
  dayScale: number;
  limits: { label: string }[]; limitsWith: (extra: (nutrient: Nutrient) => number) => { label: string }[];
};
/** Foods and swaps for each gap, with what they would add. */
async function findIdeas({ wanting, batches, per, eatenToo, have, dayScale, limits, limitsWith }: Search, db: Executor) {
  const found = new Map<string, Idea[]>();
  if (!wanting.length) return found;
  const rows = await db.select({ id: foods.id, source: foods.source, sourceFoodId: foods.sourceFoodId, name: foods.name, foodGroup: foods.foodGroup }).from(foods).where(and(eq(foods.source, 'nzfcd'), inArray(foods.sourceFoodId, [...new Set(FOOD_IDEAS.map(({ food }) => food))])));
  const byId = new Map(rows.map((row) => [row.sourceFoodId, row]));
  const [valuesOf, keptFor] = [await loadFoodValues(rows.map(({ id }) => id), db), await loadLosses(rows.map((row) => cookingOf(row, null).loss), db)];
  const alreadyOver = new Set(limits.map(({ label }) => label));

  const options = FOOD_IDEAS.flatMap((idea) => {
    const food = byId.get(idea.food);
    if (!food || (idea.kind === 'eat' && (!eatenToo || have.has(idea.food)))) return [];
    // What is eaten as it is has no cooking to allow for.
    const values = valuesOf(food.id, null, idea.kind === 'eat' ? undefined : keptFor(cookingOf(food, null).loss));
    const per100 = (nutrient: Nutrient) => { const value = values[nutrient]; return value && value.kind !== 'uncertain' ? value.amount * value.kept : null; };
    const recipes = new Set<string>();
    let grams = 0;
    const replaced: { line: NutritionLine; grams: number }[] = [];
    if (idea.kind === 'eat') grams = (idea.grams * TIMES_A_WEEK) / 7;
    else for (const { recipe, portions, lines } of batches) {
      if (idea.kind === 'add') {
        const words = `${recipe.name} | ${lines.filter(({ matters }) => matters).map(({ name }) => name).join(' | ')}`;
        if (!idea.suits.test(words) || idea.has.test(words)) continue;
        grams += (idea.grams * portions) / per;
        recipes.add(recipe.name);
      } else for (const line of lines) {
        const from = recipe.lines.find(({ id }) => id === line.id)?.match.food?.name;
        if (!line.matters || !line.counted || !line.grams || !from || !idea.from.test(from)) continue;
        const swapped = (line.grams * idea.share * portions) / recipe.servings / per;
        grams += swapped;
        replaced.push({ line, grams: swapped });
        recipes.add(recipe.name);
      }
    }
    if (!grams) return [];
    /** Empty when the source has no value for either food, as then the change is not known. */
    const change = (nutrient: Nutrient): number | null => {
      const gained = per100(nutrient);
      const lost = replaced.map(({ line, grams: gone }) => { const value = line.values[nutrient]; return value && value.kind !== 'uncertain' ? (value.amount * value.kept * gone) / 100 : null; });
      return gained === null || lost.includes(null) ? null : (gained * grams) / 100 - lost.reduce<number>((sum, value) => sum + value!, 0);
    };
    // Fixing one gap must not take you over a limit.
    if (limitsWith((nutrient) => Math.max(0, change(nutrient) ?? 0) * dayScale).some(({ label }) => !alreadyOver.has(label))) return [];
    return [{ idea, food, recipes: [...recipes], change }];
  });
  for (const gap of wanting) {
    const parts = NUTRITION_ROWS[gap.key].parts as readonly Nutrient[];
    found.set(gap.key, pickIdeas(options.flatMap(({ idea, food, recipes, change }) => {
      if (gap.key === 'calcium' && POOR_CALCIUM.has(idea.food)) return [];
      const changes = parts.map(change);
      if (changes.includes(null)) return [];
      const amount = changes.reduce<number>((sum, value) => sum + value!, 0);
      return [{ kind: idea.kind, name: idea.name, source: food.source, sourceFoodId: food.sourceFoodId, recipes, grams: idea.kind === 'swap' ? null : idea.grams, share: idea.kind === 'swap' ? idea.share : 1, what: idea.kind === 'swap' ? idea.what : '', amount, percent: (amount / gap.goal) * 100 }];
    })));
  }
  return found;
}

/** Different plants in each week's food. Only confirmed foods count, and regular foods you have at least once a week. */
function countPlants(batches: LoadedBatch[], diet: Awaited<ReturnType<typeof getRestOfDiet>>) {
  const every = diet.foods.filter(({ timesPerWeek }) => timesPerWeek >= 1).flatMap(({ food }) => plantOf(food) ?? []);
  const weekly = (batches.length ? batches : [null]).map((batch) => new Set([...every, ...(batch?.recipe.lines ?? []).flatMap((line) => (line.counted && line.shareEaten > 0 && line.match.food ? plantOf(line.match.food) ?? [] : []))]));
  return { perWeek: weekly.reduce((sum, plants) => sum + plants.size, 0) / weekly.length, names: [...new Set(weekly.flatMap((plants) => [...plants]))].sort() };
}
