import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { todayInNz } from '../src/domain/dates';
import type { FoodPack } from '../src/domain/food-files';
import { NUTRIENTS, type Nutrient } from '../src/domain/nutrients';
import { fetchPage } from '../src/lib/fetch-page';
import { serveMcp } from '../src/mcp/endpoint';
import { setDietSettings } from '../src/services/diet';
import { importFoodData } from '../src/services/foods';
import { addRecipe, updateRecipe } from '../src/services/recipes';
import { updateRotation } from '../src/services/rotation';
import { setNutritionProfile } from '../src/services/targets';
import { connect, RESOURCE, testAuth } from './claude';
import { emptyDatabase } from './helpers';

vi.mock('../src/lib/fetch-page', () => ({ fetchPage: vi.fn() }));

let client: Client;
beforeEach(async () => {
  await emptyDatabase();
  const auth = testAuth();
  const { tokens } = await connect(auth);
  client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(RESOURCE), {
    requestInit: { headers: { authorization: `Bearer ${tokens.access_token}` } },
    fetch: async (url, init) => {
      const request = new Request(url, init);
      request.headers.set('host', 'localhost:3000');
      return serveMcp(request, auth);
    },
  }));
});
afterEach(async () => { vi.restoreAllMocks(); await client.close(); });

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const result = await client.callTool({ name, arguments: args });
  const [block] = result.content as { type: 'text'; text: string }[];
  return { failed: result.isError === true, text: block!.text };
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ok = async (name: string, args?: Record<string, unknown>): Promise<any> => {
  const { failed, text } = await call(name, args);
  expect(failed, text).toBe(false);
  return JSON.parse(text);
};
const nobody = '00000000-0000-4000-8000-000000000000';
const curry = { name: 'Curry', servings: 8, proteinPerPortion: 30, ingredients: [
  { name: 'Chicken thighs', quantity: 1, unit: 'kg' as const, aisle: 'meat_fish' as const }, { name: 'Salt', pantryStaple: true }], steps: ['Cook it'] };

describe('the tool list', () => {
  it('has every tool, says which only read, and offers no delete', async () => {
    const { tools } = await client.listTools();
    const reads = tools.filter((tool) => tool.annotations?.readOnlyHint).map((tool) => tool.name).sort();
    const writes = tools.filter((tool) => tool.annotations?.readOnlyHint === false).map((tool) => tool.name).sort();
    expect(reads).toEqual(['get_cook_log', 'get_nutrition_profile', 'get_recipe', 'get_recipe_nutrition', 'get_rotation', 'get_shopping_list', 'list_batches', 'search_foods', 'search_recipes']);
    expect(writes).toEqual(['add_batch', 'add_recipe', 'correct_portions', 'create_shopping_list', 'import_recipe', 'log_cook', 'mark_meal', 'match_ingredient', 'set_meal_batch', 'set_regular_food', 'set_supplement', 'update_recipe', 'update_rotation', 'update_shopping_list']);
    expect(tools).toHaveLength(23);
    for (const tool of tools) {
      expect(tool.title).toBeTruthy();
      expect(tool.description).toBeTruthy();
      if (!tool.annotations?.readOnlyHint) expect(typeof tool.annotations?.destructiveHint).toBe('boolean');
      // Claude refuses a choice of shapes at the top level.
      expect(tool.inputSchema.type).toBe('object');
      for (const key of ['anyOf', 'oneOf', 'allOf']) expect(tool.inputSchema).not.toHaveProperty(key);
    }
  });
  it('tells Claude how to use it', () => expect(client.getInstructions()).toMatch(/one at lunch and one at dinner/));
});

describe('recipes', () => {
  it('add_recipe, search_recipes and get_recipe', async () => {
    const added = await ok('add_recipe', curry);
    expect(added).toMatchObject({ name: 'Curry', proteinIsEstimate: true, proteinAgainstTarget: '5 g under your 35 to 45 g target', url: `http://localhost:3000/recipes/${added.id}` });
    expect(await ok('search_recipes', { query: 'chicken' })).toMatchObject([{ id: added.id, timesMade: 0 }]);
    expect(await ok('search_recipes', { query: 'tofu' })).toEqual([]);
    const found = await ok('get_recipe', { recipeId: added.id });
    expect(found.ingredients[0]).toMatchObject({ quantity: 1000, unit: 'g' });
    expect(found.scaled).toEqual({ portions: 4, ingredients: ['500 g Chicken thighs', 'Salt'] });
  });
  it('update_recipe changes only what is given and returns before and after', async () => {
    const { id } = await addRecipe(curry);
    const { before, after } = await ok('update_recipe', { recipeId: id, tweaks: 'Less salt' });
    expect([before.tweaks, after.tweaks]).toEqual(['', 'Less salt']);
    expect(after.ingredients).toEqual(before.ingredients);
  });
  it('update_recipe archives and restores, but not a recipe in the rotation', async () => {
    const { id } = await addRecipe(curry);
    expect((await ok('update_recipe', { recipeId: id, archived: true })).after.archivedAt).toBeTruthy();
    expect(await ok('search_recipes')).toEqual([]);
    expect((await ok('update_recipe', { recipeId: id, archived: false })).after.archivedAt).toBeNull();
    await updateRotation({ action: 'set_order', slots: [{ recipeId: id }] });
    expect(await call('update_recipe', { recipeId: id, archived: true })).toMatchObject({ failed: true, text: expect.stringMatching(/rotation/) });
  });
});

describe('import_recipe', () => {
  const url = 'https://example.com/pie';
  const data = { '@type': 'Recipe', name: 'Pie', recipeYield: 4, recipeIngredient: ['500 g mince'], recipeInstructions: ['Bake.'] };
  it('saves a draft to approve, and shows a recipe you already have without changing it', async () => {
    vi.mocked(fetchPage).mockResolvedValue({ url, html: `<script type="application/ld+json">${JSON.stringify(data)}</script>` });
    const { saved, check } = await ok('import_recipe', { url });
    expect(saved).toMatchObject({ status: 'draft', sourceUrl: url, proteinIsEstimate: true });
    expect(check).toEqual([]);
    expect(await ok('import_recipe', { url })).toMatchObject({ saved: null, existing: { id: saved.id, hasIngredients: true }, found: { name: 'Pie' } });
    expect(await ok('search_recipes')).toHaveLength(1);
    expect((await ok('update_recipe', { recipeId: saved.id, status: 'active' })).after.status).toBe('active');
  });
  it('explains a paywall and says it reaches the web', async () => {
    expect(await call('import_recipe', { url: 'https://cooking.nytimes.com/recipes/1' })).toMatchObject({ failed: true, text: expect.stringMatching(/Paste/) });
    const { tools } = await client.listTools();
    expect(tools.filter((tool) => tool.annotations?.openWorldHint).map((tool) => tool.name)).toEqual(['import_recipe']);
  });
});

describe('cooks', () => {
  it('log_cook records today by default, and get_cook_log finds it', async () => {
    const { id } = await addRecipe(curry);
    const { cook, stats } = await ok('log_cook', { recipeId: id, rating: 'love', notes: 'More chilli' });
    expect(cook.cookedOn).toBe((await ok('get_rotation')).today);
    const again = await ok('log_cook', { recipeId: id });
    expect([again.alreadyLogged, again.cook.id, (await ok('list_batches')).batches]).toEqual([true, cook.id, [again.batch]]);
    expect(stats).toMatchObject({ timesMade: 1, lastRating: 'love' });
    expect(await ok('get_cook_log', { rating: 'love' })).toMatchObject([{ recipeName: 'Curry', notes: 'More chilli' }]);
    expect(await ok('get_cook_log', { rating: 'ok' })).toEqual([]);
  });
});

describe('the rotation', () => {
  it("answers what's next, and update_rotation returns the order before and after", async () => {
    const [a, b, c] = [await addRecipe(curry), await addRecipe({ ...curry, name: 'Stew' }), await addRecipe({ ...curry, name: 'Pie' })];
    const names = (order: { name: string }[]) => order.map(({ name }) => name);
    expect(names((await ok('update_rotation', { action: 'set_order', slots: [{ recipeId: a.id }, { recipeId: b.id, portions: 6 }] })).after)).toEqual(['Curry', 'Stew']);
    const rotation = await ok('get_rotation', { days: 3 });
    expect(rotation).toMatchObject({ lunch: { today: { status: 'no_batch' }, current: null }, nextCook: { recipe: { name: 'Curry' }, cookOn: rotation.today }, order: [{ place: 1 }, { portions: 6 }] });
    expect(rotation.comingDays).toHaveLength(2);
    const change = await ok('update_rotation', { action: 'skip', slotId: rotation.order[0].slotId });
    expect([names(change.before), names(change.after)]).toEqual([['Curry', 'Stew'], ['Stew', 'Curry']]);
    const { nextCook } = await ok('log_cook', { recipeId: b.id });
    expect(nextCook.recipe.name).toBe('Curry');
    const slots = rotation.order.map(({ slotId, recipeId }: { slotId: string; recipeId: string }) => ({ slotId, recipeId }));
    expect((await ok('update_rotation', { action: 'set_order', slots: [...slots, { recipeId: c.id }] })).after).toHaveLength(3);
  });
  it('explains a change with something missing', async () => expect((await call('update_rotation', { action: 'skip' })).text).toMatch(/slotId/));
});

describe('batches', () => {
  it('sets batches for each meal, marks meals and corrects portions, with before and after', async () => {
    const [{ id: a }, { id: b }] = [await addRecipe(curry), await addRecipe({ ...curry, name: 'Stew' })];
    const { batch: fresh } = await ok('log_cook', { recipeId: a, portions: 4 });
    const { batch: rest } = await ok('add_batch', { recipeId: b, portionsLeft: 1 });
    expect([fresh, rest]).toMatchObject([{ name: 'Curry', leftovers: false, portionsLeft: 4 }, { name: 'Stew', leftovers: true, cookedOn: null, portionsLeft: 1 }]);
    const set = await ok('set_meal_batch', { meal: 'lunch', currentBatchId: rest.batchId, nextBatchId: fresh.batchId });
    expect(set).toMatchObject({ before: { current: null, next: null }, after: { current: { name: 'Stew' }, next: { name: 'Curry' } } });
    await ok('set_meal_batch', { meal: 'dinner', currentBatchId: fresh.batchId });
    expect(await ok('mark_meal', { meal: 'lunch', status: 'eaten' })).toMatchObject({ before: { status: 'planned', batch: { portionsLeft: 1 } }, after: { status: 'eaten', batch: { name: 'Stew', portionsLeft: 0 } } });
    expect(await ok('mark_meal', { meal: 'dinner', status: 'skipped' })).toMatchObject({ before: { status: 'planned' }, after: { status: 'skipped', batch: null } });
    expect(await ok('correct_portions', { batchId: fresh.batchId, portionsLeft: 3 })).toMatchObject({ before: { portionsLeft: 4 }, after: { portionsLeft: 3 } });
    expect(await ok('get_rotation')).toMatchObject({ lunch: { current: { name: 'Curry' }, next: null }, comingDays: [{ lunch: { status: 'planned', name: 'Curry' }, dinner: { name: 'Curry' } }, { lunch: { name: 'Curry' }, dinner: { status: 'no_batch' } }, {}, {}, {}, {}] });
    expect((await ok('list_batches')).batches).toHaveLength(1);
    expect((await ok('list_batches', { includeFinished: true })).batches).toHaveLength(2);
  });
  it('explains what is wrong', async () => {
    const { id } = await addRecipe(curry);
    const { batch } = await ok('add_batch', { recipeId: id, portionsLeft: 1 });
    for (const [name, args, message] of [
      ['add_batch', { recipeId: nobody, portionsLeft: 1 }, /does not exist/], ['set_meal_batch', { meal: 'lunch', currentBatchId: nobody }, /does not exist/], ['set_meal_batch', { meal: 'lunch' }, /Say which batch/],
      ['mark_meal', { meal: 'lunch', status: 'swapped' }, /batchId/], ['mark_meal', { meal: 'lunch', status: 'eaten' }, /Say which batch/], ['mark_meal', { meal: 'lunch', status: 'eaten', date: '2099-01-01', batchId: batch.batchId }, /only be skipped/], ['correct_portions', { batchId: 'made-up', portionsLeft: 1 }, /batch id/],
    ] as const) expect(await call(name, args), name).toMatchObject({ failed: true, text: expect.stringMatching(message) });
  });
});

describe('shopping lists', () => {
  it('create_shopping_list, get_shopping_list and update_shopping_list', async () => {
    expect(await call('get_shopping_list')).toMatchObject({ failed: true, text: expect.stringMatching(/no shopping list yet/) });
    const { id } = await addRecipe(curry);
    const list = await ok('create_shopping_list', { batches: [{ recipeId: id }, { recipeId: id, portions: 8 }] });
    expect(list.aisles).toMatchObject([{ aisle: 'Meat and fish', items: [{ name: 'Chicken thighs', toBuy: '1.5 kg', ticked: false }] }, { aisle: 'Check at home', items: [{ name: 'Salt' }] }]);
    const [chicken, salt] = list.aisles.map((aisle: { items: { id: string }[] }) => aisle.items[0]!.id);
    const { before, after } = await ok('update_shopping_list', { listId: list.id, tick: [chicken], need: [salt], add: [{ name: 'Milk', aisle: 'chilled' }] });
    expect(before.text).toContain('Chicken');
    expect(after.text).toBe('Curry\n\nDairy, eggs and chilled:\n- Milk\n\nOther:\n- Salt');
    expect(await ok('get_shopping_list')).toMatchObject({ id: list.id, text: after.text, otherListsInUse: [] });
  });
  it('refuses a recipe with no ingredients, and an empty change', async () => {
    const { id } = await addRecipe(curry);
    const list = await ok('create_shopping_list', { batches: [{ recipeId: id }] });
    expect((await call('update_shopping_list', { listId: list.id })).text).toMatch(/Say what to change/);
    await updateRecipe(id, { ingredients: [] });
    expect((await call('create_shopping_list', { batches: [{ recipeId: id }] })).text).toMatch(/no ingredients/);
  });
});

describe('nutrition', () => {
  // Made-up values. Rice is 700 g for 4 portions: 3.5 mg iron. Tomatoes are 800 g: 80 mg vitamin C.
  const every = Object.keys(NUTRIENTS) as Nutrient[];
  const food = (id: string, name: string, group: string, values: Partial<Record<Nutrient, string>>, missing: Nutrient[] = []) => ({
    id, name, otherNames: '', group, ediblePercent: '100', measures: id === 'M1' ? [{ label: '1 cup', grams: '250', density: null }] : [],
    values: every.filter((nutrient) => !missing.includes(nutrient)).map((nutrient) => ({ nutrient, amount: values[nutrient] ?? '0', unit: NUTRIENTS[nutrient].unit, kind: 'value' as const, code: '' })),
  });
  const usda = { ...food('U1', 'Milk, whole, 3.25% milkfat, with added vitamin D', 'Dairy and Egg Products', {}), measures: [{ label: '1 fl oz', grams: '30', density: null }], values: [{ nutrient: 'vitamin_k' as const, amount: '4', unit: NUTRIENTS.vitamin_k.unit, kind: 'value' as const, code: '' }] };
  const pack: FoodPack = { format: 1, sources: [
    { source: 'nzfcd', release: 'one', retention: [], foods: [food('R1', 'Rice, white, raw', 'Cereals', { iron: '0.5' }), food('T1', 'Tomato, red, raw', 'Vegetables and pulses', { vitamin_c: '10' }, ['selenium']), food('M1', 'Milk, plain', 'Dairy', { calcium: '120' }, ['vitamin_k'])] },
    { source: 'usda_sr', release: 'one', retention: [], foods: [usda] }] };
  const profile = () => setNutritionProfile({ dateOfBirth: `${Number(todayInNz().slice(0, 4)) - 35}-01-01`, sex: 'female' });
  type Row = { nutrient: string; [key: string]: unknown };
  const row = (result: { nutrients: Row[] }, nutrient: string) => result.nutrients.find((item) => item.nutrient === nutrient)!;
  let recipeId: string;
  beforeEach(async () => {
    await importFoodData(gzipSync(JSON.stringify(pack)));
    recipeId = (await addRecipe({ name: 'Red rice', servings: 4, proteinPerPortion: 20, ingredients: [{ name: 'White rice', quantity: 700, unit: 'g' }, { name: 'Tomatoes', quantity: 800, unit: 'g' }] })).id;
  });
  const matchAll = async () => {
    for (const { ingredientId, canned, match } of (await ok('get_recipe_nutrition', { recipeId })).ingredients) await ok('match_ingredient', { ingredientId, canned, foodId: match.food.foodId });
  };

  it('gives no figures until matches are confirmed, then gives units, targets, coverage and sources', async () => {
    await profile();
    const before = await ok('get_recipe_nutrition', { recipeId });
    expect(row(before, 'iron')).toMatchObject({ amount: null, coveragePercent: 0, status: 'not_enough_data' });
    expect(before.ingredients[0]).toMatchObject({ name: 'White rice', counted: false, match: { status: 'suggested', food: { sourceFoodId: 'R1' } } });
    const { ingredientId, match } = before.ingredients[0];
    const change = await ok('match_ingredient', { ingredientId, foodId: match.food.foodId });
    expect([change.before.status, change.after.status, change.usedIn]).toEqual(['suggested', 'confirmed', [expect.objectContaining({ recipe: 'Red rice', gramsEatenInBatch: 700 })]]);
    await matchAll();
    const after = await ok('get_recipe_nutrition', { recipeId });
    // 3.5 mg over 4 portions, against 33% of 18 mg.
    expect(row(after, 'iron')).toMatchObject({ unit: 'mg', amount: 0.875, coveragePercent: 100, oneMealsShare: 5.94, percentOfOneMealsShare: 14, mainlyFrom: [{ name: 'White rice', percent: 100, sources: ['FOODfiles R1'] }], dailyTarget: { official: 18, averageNeed: 8, source: expect.stringContaining('eatforhealth.gov.au') } });
    // The source has no selenium for tomato, so there is no figure and no zero.
    expect(row(after, 'selenium')).toMatchObject({ amount: null, status: 'not_enough_data' });
    expect(after).toMatchObject({ proteinEnteredByHand: 20, caution: expect.stringMatching(/not a diagnosis/), sources: { FOODfiles: expect.stringContaining('New Zealand Food Composition Database') } });
    expect(JSON.stringify(after)).not.toMatch(/likely_low/);
  });
  it('get_nutrition_profile only says likely low once the rest of the diet is there', async () => {
    await profile();
    await matchAll();
    await updateRotation({ action: 'set_order', slots: [{ recipeId, portions: 4 }] });
    const { batch } = await ok('add_batch', { recipeId, portionsLeft: 14 });
    for (const meal of ['lunch', 'dinner']) await ok('set_meal_batch', { meal, currentBatchId: batch.batchId });
    const meal = await ok('get_nutrition_profile');
    expect(meal).toMatchObject({ basis: 'average_meal', mealSharePercent: 33, coveragePercent: 100 });
    expect(meal.days).toHaveLength(7);
    const today = todayInNz();
    expect(meal.days.find(({ date }: { date: string }) => date === today)).toMatchObject({ planned: true, lunch: { status: 'planned', recipe: 'Red rice' } });
    expect(JSON.stringify(meal)).not.toMatch(/likely_low/);
    const one = await ok('get_nutrition_profile', { date: today });
    // Two portions of 0.875 mg.
    expect(row(one, 'iron')).toMatchObject({ amount: 1.75, percentOfDailyTarget: 9 });
    expect(one).toMatchObject({ basis: 'one_day', date: today, unknownMeals: 0 });
    expect(JSON.stringify(one)).not.toMatch(/likely_low/);
    await setDietSettings({ coversMost: true });
    await ok('set_supplement', { name: 'Iron', timesPerWeek: 7, doses: [{ nutrient: 'iron', amount: 5, unit: 'mg' }] });
    const day = await ok('get_nutrition_profile', { period: 'rotation' });
    // 3.5 mg over 4 portions, twice a day, plus 5 mg.
    expect(row(day, 'iron')).toMatchObject({ status: 'likely_low', fromFood: 1.75, fromSupplements: 5, amount: 6.75, percentOfDailyTarget: 37, coveragePercent: 100 });
    expect(day).toMatchObject({ basis: 'average_day', supplements: [{ name: 'Iron', counting: true }], differentPlants: { plants: ['tomato'] }, foodsUsed: [{ name: 'White rice', sourceFoodId: 'R1' }, { name: 'Tomatoes', sourceFoodId: 'T1' }] });
    expect(day.nutrients[0].status).toBe('likely_low');
  });
  it('says so when there are no targets', async () => {
    expect(await ok('get_nutrition_profile')).toMatchObject({ targets: expect.stringMatching(/Settings/), nutrients: [] });
    expect(await ok('get_recipe_nutrition', { recipeId })).toMatchObject({ targets: expect.stringMatching(/Settings/) });
    expect(await ok('set_supplement', { name: 'Iron', timesPerWeek: 7, doses: [{ nutrient: 'iron', amount: 50, unit: 'mg' }] })).toMatchObject({ aboveLimit: [], limitsNotChecked: expect.stringMatching(/Settings/) });
  });
  it('search_foods shows measures, sources and missing values', async () => {
    const { foods: [milk] } = await ok('search_foods', { query: 'milk', nutrients: ['calcium', 'vitamin_k'] });
    expect(milk).toMatchObject({ name: 'Milk, plain', sourceFoodId: 'M1', usdaFood: { sourceFoodId: 'U1' }, measures: [{ measure: '1 cup', grams: 250 }, { measure: '1 fl oz', grams: 30 }], per100g: [{ nutrient: 'calcium', amount: 120, unit: 'mg' }, { nutrient: 'vitamin_k', amount: null }] });
    expect(await ok('search_foods', { query: 'zzz' })).toMatchObject({ foods: [], note: expect.stringMatching(/Nothing found/) });
  });
  it('set_regular_food adds, changes only what is given, stops and restarts', async () => {
    const { foods: [milk] } = await ok('search_foods', { query: 'milk' });
    const { before, after } = await ok('set_regular_food', { foodId: milk.foodId, usdaFoodId: milk.usdaFood.foodId, quantity: 2, measure: '1 cup', timesPerWeek: 7 });
    expect([before, after]).toMatchObject([null, { grams: 500, timesPerWeek: 7, counting: true }]);
    const { regularFoodId } = after;
    expect((await ok('set_regular_food', { regularFoodId, timesPerWeek: 3 })).after).toEqual({ ...after, timesPerWeek: 3 });
    expect(await call('set_regular_food', { regularFoodId, measure: null })).toMatchObject({ failed: true, text: expect.stringMatching(/new amount/) });
    expect((await ok('set_regular_food', { regularFoodId, measure: null, quantity: 200 })).after).toMatchObject({ grams: 200, measure: 'g', usdaFood: { sourceFoodId: 'U1' } });
    expect((await ok('set_regular_food', { regularFoodId, counting: false })).after.counting).toBe(false);
    expect((await ok('get_nutrition_profile')).notCountedNow.regularFoods).toMatchObject([{ regularFoodId, grams: 200 }]);
    expect((await ok('set_regular_food', { regularFoodId, counting: true })).after.counting).toBe(true);
  });
  it('set_supplement changes only what is given, and passes on a limit', async () => {
    await profile();
    const { after, aboveLimit } = await ok('set_supplement', { name: 'Magnesium', timesPerWeek: 7, doses: [{ nutrient: 'magnesium', amount: 400, unit: 'mg' }] });
    expect(aboveLimit).toMatchObject([{ nutrient: 'magnesium', total: 400, limit: 350, unit: 'mg', source: expect.stringContaining('magnesium') }]);
    const changed = await ok('set_supplement', { supplementId: after.supplementId, timesPerWeek: 3 });
    expect(changed).toMatchObject({ before: { timesPerWeek: 7 }, after: { name: 'Magnesium', timesPerWeek: 3, doses: after.doses }, aboveLimit: [] });
    expect((await ok('set_supplement', { supplementId: after.supplementId, counting: false })).after.counting).toBe(false);
  });
  it('undoes the change when the limit check fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const targets = await import('../src/services/targets');
    vi.spyOn(targets, 'getMyTargets').mockRejectedValue(new Error('down'));
    expect(await call('set_supplement', { name: 'Iron', timesPerWeek: 7, doses: [{ nutrient: 'iron', amount: 5, unit: 'mg' }] })).toMatchObject({ failed: true, text: expect.stringMatching(/nothing was changed/) });
    vi.restoreAllMocks();
    expect((await ok('get_nutrition_profile')).supplements).toEqual([]);
  });
  it('refuses made-up ids, the wrong form, USDA main foods, IU for iron and empty changes', async () => {
    const [{ ingredientId, match }] = (await ok('get_recipe_nutrition', { recipeId })).ingredients;
    const { foods: [milk] } = await ok('search_foods', { query: 'milk' });
    for (const [name, args, message] of [
      ['get_recipe_nutrition', { recipeId: 'made-up' }, /does not exist/], ['match_ingredient', { ingredientId: nobody, foodId: match.food.foodId }, /does not exist/], ['match_ingredient', { ingredientId, foodId: nobody }, /does not exist/],
      ['match_ingredient', { ingredientId, canned: true, foodId: match.food.foodId }, /Set canned to false/], ['match_ingredient', { ingredientId, foodId: milk.usdaFood.foodId }, /New Zealand database/],
      ['set_regular_food', { regularFoodId: nobody, quantity: 1 }, /does not exist/], ['set_regular_food', {}, /to add a food/], ['set_regular_food', { foodId: milk.foodId, quantity: 1 }, /timesPerWeek/], ['set_regular_food', { foodId: milk.foodId, quantity: 1, measure: '1 bucket', timesPerWeek: 1 }, /no weight/],
      ['set_supplement', { supplementId: nobody }, /Say what to change/], ['set_supplement', { name: 'Iron', timesPerWeek: 7, doses: [{ nutrient: 'iron', amount: 5, unit: 'IU' }] }, /IU/],
    ] as const) expect(await call(name, args), name).toMatchObject({ failed: true, text: expect.stringMatching(message) });
    expect(await ok('get_nutrition_profile')).toMatchObject({ regularFoods: [], supplements: [] });
  });
});

describe('errors', () => {
  it.each([['get_recipe', { recipeId: nobody }], ['get_recipe', { recipeId: 'made-up' }], ['update_recipe', { recipeId: nobody, name: 'x' }], ['log_cook', { recipeId: nobody }],
    ['get_shopping_list', { listId: 'made-up' }], ['update_shopping_list', { listId: nobody, name: 'x' }], ['create_shopping_list', { batches: [{ recipeId: nobody }] }]])('%s says what was not found', async (name, args) => {
    expect(await call(name, args)).toMatchObject({ failed: true, text: expect.stringMatching(/does not exist/) });
  });
  it.each([['add_recipe', { name: 'x' }, /servings/], ['add_recipe', { ...curry, surprise: 1 }, /surprise/], ['log_cook', { recipeId: nobody, cookedOn: '2999-01-01' }, /up to today/],
    ['log_cook', { recipeId: nobody, rating: 'amazing' }, /rating/], ['search_recipes', { limit: 9999 }, /limit/]] as const)('%s explains bad input', async (name, args, message) => {
    const { failed, text } = await call(name, args);
    expect(failed).toBe(true);
    expect(text).toMatch(message);
  });
  it('hides the details of a server fault', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { getDb } = await import('../src/db');
    vi.spyOn(getDb(), 'transaction').mockRejectedValueOnce(new Error('secret connection string'));
    const { failed, text } = await call('add_recipe', curry);
    expect(failed).toBe(true);
    expect(text).toMatch(/nothing was changed/);
    expect(text).not.toMatch(/secret/);
    expect(log).toHaveBeenCalled();
  });
});
