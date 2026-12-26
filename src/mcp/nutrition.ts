import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { Gap } from '../domain/gaps';
import { FOOD_SOURCES, NUTRIENT_KEYS, type FoodSource } from '../domain/nutrients';
import type { NutrientTotal } from '../domain/nutrition';
import { DOSE_FORM_KEYS, DOSE_FORMS, DOSE_UNITS, SUPPLEMENT_NUTRIENTS, type OverLimit } from '../domain/supplements';
import { forOneMeal, type DailyTarget } from '../domain/targets';
import { WEIGHED_AS } from '../domain/food-weight';
import { describeOver } from '../lib/diet-text';
import { describeIdea, describeLimit, NUTRIENT_CAUTIONS } from '../lib/nutrition-text';
import { getAverageDay, PERIODS, withLimits } from '../services/average-day';
import { changeRegularFood, changeSupplement, getRestOfDiet, listMeasures, type RestOfDiet } from '../services/diet';
import { getFood, searchFoods } from '../services/foods';
import { confirmMatch, getRecipeAmounts, suggestNzFoods, suggestUsdaFoods, type Match } from '../services/ingredient-foods';
import { getRecipeNutrition } from '../services/nutrition';
import { getRecipe } from '../services/recipes';
import { getMyTargets } from '../services/targets';
import { both, CHANGE, link, READ, reply } from './reply';

const CAUTION = 'An estimate of what is eaten, not a diagnosis. Only a GP or blood test can confirm a deficiency.';
const NO_PROFILE = 'No daily targets yet. The user can add their date of birth and sex in Settings on the site.';
/** Estimates, so three digits is as exact as they get. */
const round = (value: number) => Number(value.toPrecision(3));
/** Rounds down, so 79.9% never reads as the 80% that is needed. */
const percent = (share: number) => Math.floor(share * 100 + 1e-6);

/** Short names, so long replies stay readable. "sources" in the reply says what they are. */
const SHORT: Record<FoodSource, string> = { nzfcd: 'FOODfiles', usda_sr: 'USDA' };
const SOURCES = { FOODfiles: `${FOOD_SOURCES.nzfcd.name}, ${FOOD_SOURCES.nzfcd.release}`, USDA: `${FOOD_SOURCES.usda_sr.name}, ${FOOD_SOURCES.usda_sr.release}. Only used for vitamin K and weights` };

type FoodRef = { source: FoodSource; sourceFoodId: string; id: string; name: string };
const foodView = (food: FoodRef | null) => food && { foodId: food.id, name: food.name, source: SHORT[food.source], sourceFoodId: food.sourceFoodId };
type Used = { name: string; source: FoodSource; foodId: string; usdaFoodId: string | null };

/** One figure with its coverage and where it comes from. The amount is left empty when there is too little data to give one. */
function figure(total: NutrientTotal, used: Used[]) {
  const refs = (name: string) => [...new Set(used.filter((food) => food.name.toLowerCase() === name.toLowerCase()).map((food) => (total.key === 'vitamin_k' && food.usdaFoodId ? `FOODfiles ${food.foodId}, USDA ${food.usdaFoodId} where that has no value` : `${SHORT[food.source]} ${food.foodId}`)))];
  return {
    nutrient: total.key, label: total.label, unit: total.unit, amount: total.enough && total.amount !== null ? round(total.amount) : null, coveragePercent: percent(total.coverage),
    ...(!total.enough && { status: 'not_enough_data', ...(total.unmeasured && { because: `The amount of ${total.unmeasured} is not known, and it matters most here` }) }),
    ...(total.enough && { mainlyFrom: total.contributors.slice(0, 3).map(({ name, share }) => ({ name, percent: Math.round(share * 100), sources: refs(name) })) }),
    ...(total.enough && total.mayBeHigher && { note: 'May be higher, as the source is missing part of it' }),
  };
}
const targetView = (target: DailyTarget) => ({
  official: target.amount, kind: target.kind === 'rdi' ? 'recommended intake (RDI)' : 'adequate intake (AI), weaker evidence', averageNeed: target.ear, unit: target.unit,
  ...(target.yours !== null && { yours: target.yours }), ...(target.limit !== null && { limit: describeLimit(target) }), source: target.sourceUrl,
});
const limitView = (over: OverLimit) => { const { title, detail } = describeOver(over, 'food'); return { nutrient: over.nutrient, title, detail, total: round(over.total), limit: over.limit, unit: over.unit, source: over.sourceUrl }; };

type RegularFood = RestOfDiet['foods'][number];
const regularFoodView = (item: RegularFood | null) => item && {
  regularFoodId: item.id, food: foodView(item.food), usdaFood: foodView(item.usdaFood), quantity: item.quantity, measure: item.measure ?? 'g', grams: round(item.grams),
  ...(item.measure && { weightFrom: item.measureFrom }), guess: item.guess, timesPerWeek: item.timesPerWeek, counting: !item.archivedAt,
};
type Supplement = RestOfDiet['supplements'][number];
const supplementView = (item: Supplement | null) => item && { supplementId: item.id, name: item.name, timesPerWeek: item.timesPerWeek, doses: item.doses.map(({ nutrient, amount, unit, form }) => ({ nutrient, amount, unit, form })), source: 'The label, as given by the user', counting: !item.archivedAt };
const matchView = (match: Match) => ({ status: match.status, food: foodView(match.food), usdaFood: foodView(match.usdaFood), weighedAs: match.weighedAs, ...(match.confidence && { confidence: match.confidence }) });

const gapView = (gap: Gap, used: Used[], day: boolean, mealShare: number) => ({
  ...figure(gap.from, used),
  ...(gap.status !== 'not_enough_data' && (day
    ? { status: gap.status, fromFood: round(gap.food ?? 0), fromSupplements: round(gap.supplements), amount: round(gap.total) }
    : { oneMealsShare: round(forOneMeal(gap.target, mealShare).amount) })),
  ...(gap.status !== 'not_enough_data' && { [gap.most ? 'percentOfMostToHave' : day ? 'percentOfDailyTarget' : 'percentOfOneMealsShare']: percent(gap.percent / 100) }),
  dailyTarget: targetView(gap.target), ...(NUTRIENT_CAUTIONS[gap.key] && { caution: NUTRIENT_CAUTIONS[gap.key] }),
});

const uuid = (what: string) => z.string().describe(what);
const counting = z.boolean().optional().describe('false stops counting it and keeps the record. true counts it again');
const timesPerWeek = z.number().positive().max(100).optional().describe('7 is every day');

export function addNutritionTools(server: McpServer) {
  server.registerTool('get_recipe_nutrition', {
    title: 'Get a recipe’s nutrition', annotations: READ,
    description: `Nutrients in one portion of a recipe, compared with one meal's share of the daily target. "coveragePercent" is how much of the recipe a figure is based on. Below 80%, the amount is null and the status is not_enough_data.
One meal cannot show that someone is low in anything, so never say so from this. "ingredients" shows the food each one is matched to, with the ids match_ingredient needs. Only confirmed foods count.`,
    inputSchema: z.strictObject({ recipeId: uuid('The recipe id') }),
  }, ({ recipeId }) => reply(async () => {
    const [nutrition, amounts, recipe, mine] = [await getRecipeNutrition(recipeId), await getRecipeAmounts(recipeId), await getRecipe(recipeId), await getMyTargets()];
    const used = nutrition.foods.map(({ ingredient, ...food }) => ({ ...food, name: ingredient }));
    return {
      recipeId, name: nutrition.name, per: 'one portion', servings: nutrition.servings, caution: CAUTION, sources: SOURCES,
      mealSharePercent: mine?.mealShare ?? null, ...(!mine && { targets: NO_PROFILE }),
      nutrients: nutrition.nutrients.map((total) => {
        const target = mine?.targets.find(({ nutrient }) => nutrient === total.key);
        const share = target && forOneMeal(target, mine!.mealShare);
        return {
          ...figure(total, used),
          ...(share && { oneMealsShare: round(share.amount), ...(total.enough && total.amount !== null && { [share.most ? 'percentOfMostToHave' : 'percentOfOneMealsShare']: percent(total.amount / share.amount) }) }),
          ...(target && { dailyTarget: targetView(target) }), ...(NUTRIENT_CAUTIONS[total.key] && { caution: NUTRIENT_CAUTIONS[total.key] }),
        };
      }),
      proteinEnteredByHand: recipe.proteinPerPortion,
      notCounted: nutrition.notCounted, guessedWeights: nutrition.guessedWeights,
      ingredients: amounts.lines.map((line) => ({
        ingredientId: line.ingredientId, canned: line.canned, name: line.name, counted: line.counted, match: matchView(line.match),
        gramsEatenInBatch: line.eatenGrams === null ? null : round(line.eatenGrams), ...(line.weight && { weight: { from: line.weight.from, ...(line.weight.grams !== null && { guess: line.weight.guess }) } }),
        ...(line.cooking && { cooking: line.cooking.from }), ...(line.warning && { warning: line.warning }),
      })),
      url: link(`/recipes/${recipeId}`),
    };
  }));

  server.registerTool('get_nutrition_profile', {
    title: 'Get the nutrition profile', annotations: READ,
    description: `An average day, biggest likely gap first, with foods and swaps that would help. Food and supplements are kept apart.
"week" averages Monday to Sunday of this week. Each day is the lunch and dinner portions eaten, or planned for meals still to come, plus regular foods and supplements. "days" lists them: say which are planned. "rotation" is once through every recipe, at two portions a day. Give a date instead to see that one day.
A skipped meal, or one with no batch or no record, is unknown and lowers the coverage. It is never counted as zero. "unknownMeals" is how many there are.
"basis" is average_meal until the user ticks on the site that their regular foods cover most of what they eat. Then nothing can be called likely low. It becomes average_day once they have. An average meal is worked out from the known meals only.
Suggestions and their effects are worked out from the food database. Offer only these, with the effect given. Also lists regular foods and supplements, with the ids their tools need.`,
    inputSchema: z.strictObject({ period: z.enum(PERIODS).default('week').describe('Not used when a date is given'), date: z.iso.date().optional().describe('One day, like 2026-12-28') }),
  }, ({ period, date }) => reply(async () => {
    const [day, diet] = [await getAverageDay(date ? { date } : { period }), await getRestOfDiet()];
    const daily = day.basis === 'day';
    return {
      ...(date ? { date } : { period }), basis: date ? 'one_day' : daily ? 'average_day' : 'average_meal', caution: CAUTION, sources: SOURCES,
      ...(date && { note: `One day cannot show that someone is low in anything, so never say so from this.${day.coversMost ? '' : ' The user has not said that their regular foods are all here, so the day may be missing some.'}` }),
      ...(!day.who ? { targets: NO_PROFILE } : { targetsFor: day.who }), ...(!daily && { mealSharePercent: day.mealShare }),
      unknownMeals: day.unknownMeals,
      ...(period === 'rotation' && !date ? {} : { days: day.days.map(({ date: on, planned, meals, protein }) => ({ date: on, planned, ...Object.fromEntries(meals.map(({ meal, status, batch }) => [meal, { status, recipe: batch?.recipe.name ?? null }])), ...(!date && { proteinG: protein === null ? null : round(protein) }) })) }),
      recipes: day.batches, recipesWithNoIngredients: day.emptyRecipes, coveragePercent: percent(day.coverage),
      nutrients: day.gaps.map((gap) => ({
        ...gapView(gap, day.foodsUsed, daily, day.mealShare!), ...(date && gap.status !== 'not_enough_data' && { status: undefined }),
        ...(gap.ideas.length && { wouldHelp: gap.ideas.map((idea) => ({ suggestion: describeIdea(idea, new Set(day.batches.map(({ recipeId }) => recipeId)).size), adds: round(idea.amount), unit: gap.unit, per: daily ? 'day' : 'meal', percentOfTarget: percent(idea.percent / 100), source: `${SHORT[idea.source as FoodSource]} ${idea.sourceFoodId}` })) }),
      })),
      noDailyTarget: day.others.map((total) => figure(total, day.foodsUsed)),
      aboveLimit: day.limits.map(limitView), differentPlants: { count: day.plants.length, plants: day.plants, note: 'There is no official target or way to count' },
      regularFoods: diet.foods.map(regularFoodView), supplements: diet.supplements.map(supplementView),
      notCountedNow: { regularFoods: diet.stopped.foods.map(regularFoodView), supplements: diet.stopped.supplements.map(supplementView) },
      foodsUsed: day.foodsUsed.map(({ source, foodId, usdaFoodId, ...food }) => ({ ...food, source: SHORT[source], sourceFoodId: foodId, ...(usdaFoodId && { vitaminKFromUsda: usdaFoodId }) })),
      url: link(date ? `/nutrition?date=${date}` : period === 'rotation' ? '/nutrition?period=rotation' : '/nutrition'),
    };
  }));

  server.registerTool('search_foods', {
    title: 'Search the food database', annotations: READ,
    description: `Finds foods in the New Zealand food composition database. Search in plain words, such as "brown rice". "measures" are the weights set_regular_food accepts. "usdaFood" fills in vitamin K and weights, so pass its foodId along with the food's own.
Ask for "nutrients" to see values per 100 g. A null amount means the database has no value it trusts. It does not mean zero. Check whether a food is raw, cooked or canned before suggesting it.`,
    inputSchema: z.strictObject({
      query: z.string().trim().min(1).max(100), limit: z.int().min(1).max(20).default(8),
      nutrients: z.array(z.enum(NUTRIENT_KEYS)).max(NUTRIENT_KEYS.length).optional().describe('Nutrients to show per 100 g'),
      source: z.enum(['nzfcd', 'usda_sr']).default('nzfcd').describe('usda_sr finds foods that only fill in vitamin K and weights'),
    }),
  }, ({ query, limit, nutrients, source }) => reply(async () => {
    const found = [...(source === 'nzfcd' ? await suggestNzFoods(query) : []), ...(await searchFoods({ query, source, limit }))];
    const foods = [];
    for (const food of [...new Map(found.map((item) => [item.id, item])).values()].slice(0, limit)) {
      const usda = source === 'nzfcd' ? (await suggestUsdaFoods(query, food.name)).best : null;
      const values = nutrients?.length ? (await getFood(food.id)).nutrients.filter(({ nutrient }) => nutrients.includes(nutrient)) : null;
      foods.push({
        ...foodView(food), group: food.foodGroup, ...(usda && { usdaFood: foodView(usda) }), measures: (await listMeasures(food.id, usda?.id ?? null)).map(({ label, grams, from }) => ({ measure: label, grams, from })),
        ...(values && { per100g: values.map(({ nutrient, label, unit, value }) => ({ nutrient, label, unit, amount: value && value.kind !== 'uncertain' ? value.amount : null })) }), url: link(`/foods/${food.id}`),
      });
    }
    return { sources: SOURCES, foods, ...(!foods.length && { note: 'Nothing found. Try fewer or plainer words. If the site has no food data yet, the user can add it in Settings.' }) };
  }));

  server.registerTool('match_ingredient', {
    title: 'Match an ingredient to a food', annotations: { ...CHANGE, idempotentHint: true },
    description: `Confirms which database food an ingredient is, for every recipe that uses it. Show the user the food first, and call this only once they agree. Get ingredientId and canned from get_recipe_nutrition, and foodId from there or search_foods. A null foodId leaves the ingredient out of nutrition.
Returns the match before and after, and the weight it gives in each recipe. Point out any warning or guessed weight.`,
    inputSchema: z.strictObject({
      ingredientId: uuid('The ingredient id'), canned: z.boolean().default(false).describe('True when the recipe measures it in cans. The canned form has its own match'),
      foodId: z.string().nullable().describe('A New Zealand food id'), usdaFoodId: z.string().nullable().optional().describe('Fills in vitamin K and weights. Leave out to keep what is saved, or to take the suggested one for a new match'),
      weighedAs: z.enum(WEIGHED_AS).optional().describe('bought: the weight includes skin, bone or other waste. ready: only the part eaten. Leave out for the usual way'),
    }),
  }, (input) => reply(async () => {
    const { ingredientId, name, canned, before, after, uses } = await confirmMatch(input);
    return {
      ingredientId, name, canned, before: matchView(before), after: matchView(after),
      usedIn: uses.map((line) => ({ recipeId: line.recipeId, recipe: line.recipeName, gramsEatenInBatch: line.eatenGrams === null ? null : round(line.eatenGrams), ...(line.weight && { weightFrom: line.weight.from, ...(line.weight.grams !== null && { guess: line.weight.guess }) }), ...(line.warning && { warning: line.warning }) })),
    };
  }));

  server.registerTool('set_regular_food', {
    title: 'Set a regular food', annotations: CHANGE,
    description: `Adds or changes a food the user has outside their meal prep. To add one, give foodId, quantity and timesPerWeek, and check get_nutrition_profile first so it is not added twice. To change one, give regularFoodId and only what changes.
Use the amounts the user gives. Set guess to true if they are unsure. Returns the record before and after, and any limit an average day is now over.`,
    inputSchema: z.strictObject({
      regularFoodId: z.string().optional().describe('Leave out to add one'), foodId: z.string().optional().describe('From search_foods'), usdaFoodId: z.string().nullable().optional().describe('From search_foods. Needed for a measure that comes from USDA'),
      quantity: z.number().positive().max(10_000).optional().describe('How many of the measure, or grams, each time'), measure: z.string().max(500).nullable().optional().describe('Exactly as search_foods gives it. null means grams'),
      guess: z.boolean().optional(), timesPerWeek, counting,
    }),
  }, ({ regularFoodId, counting: on, ...changes }) => reply(async () => {
    const { limits, limitsKnown, ...change } = await withLimits((db) => changeRegularFood(regularFoodId ?? null, { ...changes, archived: on === undefined ? undefined : !on }, db));
    return { ...both(change, regularFoodView), aboveLimit: limits.map(limitView), ...(!limitsKnown && { limitsNotChecked: NO_PROFILE }), url: link('/diet') };
  }));

  server.registerTool('set_supplement', {
    title: 'Set a supplement', annotations: CHANGE,
    description: `Adds or changes a supplement. Use only amounts from the label, as the user gives them. Never look them up or guess. To add one, give name, timesPerWeek and doses. To change one, give supplementId from get_nutrition_profile and only what changes. A given list of doses replaces the whole list.
"form" changes how much counts, so ask for it with these: ${DOSE_FORM_KEYS.map((form) => `${form} (${DOSE_FORMS[form].nutrient})`).join(', ')}. Returns the record before and after, and any limit an average day is now over. Always pass that on.`,
    inputSchema: z.strictObject({
      supplementId: z.string().optional().describe('Leave out to add one'), name: z.string().max(200).optional(), timesPerWeek,
      doses: z.array(z.strictObject({ nutrient: z.enum(SUPPLEMENT_NUTRIENTS), amount: z.number().positive().max(1_000_000), unit: z.enum(DOSE_UNITS), form: z.enum(DOSE_FORM_KEYS).nullable().optional() })).min(1).max(50).optional().describe('For what is taken each time'),
      counting,
    }),
  }, ({ supplementId, counting: on, ...changes }) => reply(async () => {
    const { limits, limitsKnown, ...change } = await withLimits((db) => changeSupplement(supplementId ?? null, { ...changes, archived: on === undefined ? undefined : !on }, db));
    return { ...both(change, supplementView), aboveLimit: limits.map(limitView), ...(!limitsKnown && { limitsNotChecked: NO_PROFILE }), url: link('/diet') };
  }));
}
