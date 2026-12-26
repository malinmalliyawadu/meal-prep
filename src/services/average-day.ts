import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Executor } from '../db';
import { foods } from '../db/schema';
import { cookingOf } from '../domain/cooking';
import { addDays, daysFrom, todayInNz, weekStart } from '../domain/dates';
import { FOOD_IDEAS, pickIdeas, POOR_CALCIUM, TIMES_A_WEEK, type Idea } from '../domain/food-ideas';
import { compareDay, compareMeal, sortGaps, type Gap } from '../domain/gaps';
import { isUnknown, MEALS } from '../domain/meals';
import type { Nutrient } from '../domain/nutrients';
import { addUp, bestCoverage, ENOUGH, knownAmount, NUTRITION_ROWS, type NutrientTotal, type NutritionLine } from '../domain/nutrition';
import { plantOf } from '../domain/plants';
import { overLimits } from '../domain/supplements';
import { getMeals, type MealView } from './batches';
import { getRestOfDiet } from './diet';
import { parse } from './errors';
import { getRecipeLines, loadFoodValues, loadLosses } from './nutrition';
import { getRotation } from './rotation';
import { getMyTargets } from './targets';

export const PERIODS = ['week', 'rotation'] as const;
export type Period = (typeof PERIODS)[number];
/** A recipe, and how many portions of it are eaten in the time covered. */
type LoadedBatch = { portions: number } & Awaited<ReturnType<typeof getRecipeLines>>;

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

const periodInput = z.union([z.strictObject({ period: z.enum(PERIODS) }), z.strictObject({ date: z.iso.date('Use a real date, like 2026-12-28') })]);
export type DayMeals = { date: string; planned: boolean; meals: MealView[] };
/** A day is planned while any of its meals is still to come. */
function byDay(meals: MealView[]): DayMeals[] {
  return [...new Set(meals.map(({ date }) => date))].map((date) => {
    const own = meals.filter((item) => item.date === date);
    return { date, meals: own, planned: own.some(({ status }) => status === 'planned' || status === 'no_batch') || date > todayInNz() };
  });
}

/** Adds up portions and other food, and divides by a number of days or meals. Meals nobody knows about lower the coverage of every figure. */
function totalUp(batches: LoadedBatch[], parts: number, unknownMeals: number, others: NutritionLine[] = []) {
  const portions = batches.reduce((sum, batch) => sum + batch.portions, 0);
  // A recipe with no ingredients is food we know nothing about too.
  const empty = batches.filter(isEmpty).reduce((sum, batch) => sum + batch.portions, 0);
  const known = portions + unknownMeals ? 1 - (empty + unknownMeals) / (portions + unknownMeals) : 1;
  const lines = [...batches.flatMap(({ recipe, portions: eaten, lines: all }, index) => all.map((line): NutritionLine => ({ ...line, id: `${index} ${line.id}`, grams: line.grams === null ? null : (line.grams * eaten) / recipe.servings / parts }))), ...others];
  const totals = addUp(lines, 1, batches.flatMap(({ unmeasuredSalt }) => unmeasuredSalt)).map((total) => {
    const coverage = total.coverage * known;
    return joinContributors({ ...total, coverage, enough: total.enough && coverage >= ENOUGH - 1e-9 });
  });
  return { lines, totals };
}
const isEmpty = ({ lines }: LoadedBatch) => !lines.some(({ matters }) => matters);

export type AverageDay = Awaited<ReturnType<typeof getAverageDay>>;
/**
 * One day, an average day across this week, or an average day once through the rotation.
 * A day is the lunch and dinner portions eaten or planned, plus regular foods and supplements. This week is the average of its seven days.
 * Until you say your regular foods cover most of what you eat, a period is an average meal instead, and nothing is called likely low.
 */
export async function getAverageDay(input: z.input<typeof periodInput>, db: Executor = getDb()) {
  const wanted = parse(periodInput, input);
  const oneDay = 'date' in wanted;
  const period = oneDay ? 'day' as const : wanted.period;
  const [diet, mine] = [await getRestOfDiet(db), await getMyTargets(db)];
  const monday = weekStart(todayInNz());
  const [from, to] = oneDay ? [wanted.date, wanted.date] : [monday, addDays(monday, 6)];
  const meals = period === 'rotation' ? [] : await getMeals(from, to, db);
  const portionsOf = new Map<string, number>();
  if (period === 'rotation') for (const { recipe, portions } of (await getRotation(db)).order) portionsOf.set(recipe.id, (portionsOf.get(recipe.id) ?? 0) + portions);
  else for (const { batch, status } of meals) if (batch && !isUnknown(status)) portionsOf.set(batch.recipe.id, (portionsOf.get(batch.recipe.id) ?? 0) + 1);
  const batches: LoadedBatch[] = [];
  for (const [recipeId, portions] of portionsOf) batches.push({ portions, ...(await getRecipeLines(recipeId, db)) });

  const basis = oneDay || mine?.coversMost ? 'day' as const : 'meal' as const;
  const portions = batches.reduce((sum, batch) => sum + batch.portions, 0);
  const unknownMeals = meals.filter(({ status }) => isUnknown(status)).length;
  /** How many meals, or days of meals, there are. Every figure is divided by one of these. */
  const mealCount = Math.max(1, portions);
  const days = period === 'rotation' ? mealCount / MEALS.length : daysFrom(from, oneDay ? 1 : 7).length;
  const otherFood = diet.lines.map((line) => ({ ...line, name: plainName(line.name) }));
  const wholeDay = totalUp(batches, days, unknownMeals, otherFood);
  const dayLines = wholeDay.lines;
  const { totals } = basis === 'day' ? wholeDay : totalUp(batches, mealCount, 0);
  const empty = batches.filter(isEmpty);
  /** Protein is worked out for each day, so the days behind the average can be seen. */
  const each = (oneDay || period === 'rotation' ? [] : byDay(meals)).map((day) => {
    const eaten = batches.flatMap((batch) => { const count = day.meals.filter(({ batch: own, status }) => own?.recipe.id === batch.recipe.id && !isUnknown(status)).length; return count ? [{ ...batch, portions: count }] : []; });
    const protein = totalUp(eaten, 1, day.meals.filter(({ status }) => isUnknown(status)).length, otherFood).totals.find(({ key }) => key === 'protein')!;
    return { ...day, protein: protein.enough ? protein.amount! + (diet.averageDay.supplements.protein ?? 0) : null };
  });

  const targets = mine?.targets ?? [];
  const supplements = diet.averageDay.supplements;
  const gaps = sortGaps(totals.flatMap((total) => {
    const target = targets.find(({ nutrient }) => nutrient === total.key);
    return target ? [basis === 'day' ? compareDay(total, supplements[total.key] ?? 0, target) : compareMeal(total, target, mine!.mealShare)] : [];
  }));
  const limitsWith = (extra: (nutrient: Nutrient) => number) => overLimits(targets, (nutrient) => knownAmount(dayLines, nutrient) + extra(nutrient), diet.doses);
  const limits = limitsWith(() => 0);
  // One day says little about a diet, so it gets no suggestions.
  const wanting = oneDay ? [] : gaps.filter((gap) => (basis === 'day' ? gap.status === 'likely_low' || gap.status === 'below_yours' : gap.status === 'on_track' && !gap.most && gap.percent < 100));
  const ideas = await findIdeas({ wanting, batches, per: basis === 'day' ? days : mealCount, eatenToo: basis === 'day', have: new Set(diet.foods.map(({ food }) => food.sourceFoodId)), dayScale: basis === 'day' ? 1 : MEALS.length, limits, limitsWith }, db);
  return {
    period, basis, from, to, unknownMeals, coversMost: mine?.coversMost ?? false, mealShare: mine?.mealShare ?? null, who: mine && { age: mine.age, sex: mine.sex },
    /** The days behind an average. */
    days: oneDay ? byDay(meals).map((day) => ({ ...day, protein: null })) : each,
    batches: batches.map(({ recipe, portions: made }) => ({ recipeId: recipe.id, name: recipe.name, portions: made })), emptyRecipes: [...new Set(empty.map(({ recipe }) => recipe.name))],
    regular: { foods: diet.foods.length, supplements: diet.supplements.length },
    coverage: bestCoverage(totals), gaps: gaps.map((gap) => ({ ...gap, ideas: ideas.get(gap.key) ?? [] })), others: totals.filter(({ key }) => !targets.some(({ nutrient }) => nutrient === key)),
    limits, plants: listPlants(batches, diet),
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

/** Different plants in the food covered. Only confirmed foods count, and regular foods you have at least once a week. */
function listPlants(batches: LoadedBatch[], diet: Awaited<ReturnType<typeof getRestOfDiet>>) {
  const every = diet.foods.filter(({ timesPerWeek }) => timesPerWeek >= 1).flatMap(({ food }) => plantOf(food) ?? []);
  return [...new Set([...every, ...batches.flatMap(({ recipe }) => recipe.lines).flatMap((line) => (line.counted && line.shareEaten > 0 && line.match.food ? plantOf(line.match.food) ?? [] : []))])].sort();
}
