import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import type { FoodPack, PackedFood } from '../src/domain/food-files';
import { pickIdeas, type Idea } from '../src/domain/food-ideas';
import { barOf, compareDay, compareMeal, sortGaps } from '../src/domain/gaps';
import { NUTRIENTS, type Nutrient } from '../src/domain/nutrients';
import { NUTRITION_ROWS, type NutrientTotal, type NutritionRow } from '../src/domain/nutrition';
import { plantOf } from '../src/domain/plants';
import type { DailyTarget } from '../src/domain/targets';
import { describeGain, describeIdea, showPercent } from '../src/lib/nutrition-text';
import { getAverageDay, plainName } from '../src/services/average-day';
import { saveRegularFood, saveSupplement, setDietSettings } from '../src/services/diet';
import { importFoodData, searchFoods } from '../src/services/foods';
import { getRecipeAmounts, setIngredientMatch } from '../src/services/ingredient-foods';
import { addRecipe } from '../src/services/recipes';
import { updateRotation } from '../src/services/rotation';
import { setNutritionProfile } from '../src/services/targets';
import { weekStart, todayInNz } from '../src/domain/dates';
import { emptyDatabase } from './helpers';

const target = (nutrient: NutritionRow, amount: number, ear: number | null, other: Partial<DailyTarget> = {}): DailyTarget => ({ nutrient, ageFrom: 19, ageTo: null, unit: 'mg', amount, ear, kind: ear === null ? 'ai' : 'rdi', limit: null, limitKind: null, limitCovers: null, sourceUrl: '', checkedOn: '2026-12-25', yours: null, ...other });
const total = (key: NutritionRow, amount: number | null, enough = true): NutrientTotal => ({ key, label: NUTRITION_ROWS[key].label, unit: NUTRITION_ROWS[key].unit, group: 'main', amount, coverage: enough ? 1 : 0.5, enough, unmeasured: null, mayBeHigher: false, contributors: [] });

describe('chart bars', () => {
  const iron = target('iron', 20, 10);
  it('split food from supplements, and mark the average need', () => {
    expect(barOf(compareDay(total('iron', 5), 7, iron), 'day')).toEqual({ food: 25, supplements: 35, cut: false, need: 50, state: 'met' });
    expect(barOf(compareDay(total('iron', 5), 0, iron), 'day').state).toBe('short');
  });
  it('never show a target you set yourself as on track until you reach it', () => {
    const protein = target('protein', 64, 52, { yours: 140 });
    expect([50, 90, 140].map((amount) => barOf(compareDay(total('protein', amount), 0, protein), 'day').state)).toEqual(['short', 'yours', 'met']);
  });
  it('stop at the end of the chart', () => {
    expect(barOf(compareDay(total('iron', 20), 40, iron), 'day')).toMatchObject({ food: 100, supplements: 50, cut: true });
    expect(barOf(compareDay(total('iron', 80), 40, iron), 'day')).toMatchObject({ food: 150, supplements: 0, cut: true });
  });
  it('measure a meal against its share, with no average need', () => {
    expect([4, 5].map((amount) => barOf(compareMeal(total('iron', amount), iron, 25), 'meal'))).toMatchObject([{ state: 'short', need: null }, { state: 'met', need: null }]);
  });
  it('turn over only past an amount to stay under', () => {
    const sodium = target('sodium', 920, null, { limit: 2000, limitKind: 'reduce', limitCovers: 'total' });
    expect([1000, 2400].map((amount) => barOf(compareDay(total('sodium', amount), 0, sodium), 'day').state)).toEqual(['met', 'over']);
  });
});

describe('likely low', () => {
  const iron = target('iron', 18, 8);
  it('is below the average need, and on track from there up', () => {
    expect([7.9, 8, 17, 18].map((amount) => compareDay(total('iron', amount), 0, iron).status)).toEqual(['likely_low', 'on_track', 'on_track', 'on_track']);
    expect(compareDay(total('iron', 9), 0, iron).percent).toBeCloseTo(50);
  });
  it('uses the adequate intake where there is no average need, and marks it as weaker', () => {
    expect(compareDay(total('fibre', 24), 0, target('fibre', 25, null))).toMatchObject({ status: 'likely_low', weaker: true });
    expect(compareDay(total('fibre', 25), 0, target('fibre', 25, null)).status).toBe('on_track');
  });
  it('counts supplements, and keeps them apart from food', () => {
    expect(compareDay(total('iron', 5), 5, iron)).toMatchObject({ status: 'on_track', food: 5, supplements: 5, total: 10 });
  });
  it('is never said without enough data', () => {
    expect(compareDay(total('iron', 1, false), 0, iron).status).toBe('not_enough_data');
    expect(compareDay(total('iron', null, false), 50, iron).status).toBe('not_enough_data');
  });
  it('is not said for a target you set yourself', () => {
    const protein = target('protein', 64, 52, { yours: 140 });
    expect([50, 90, 140].map((amount) => compareDay(total('protein', amount), 0, protein).status)).toEqual(['likely_low', 'below_yours', 'on_track']);
  });
  it('treats sodium as an amount to stay under', () => {
    const sodium = target('sodium', 920, null, { limit: 2000, limitKind: 'reduce', limitCovers: 'total' });
    expect([500, 2000, 2400].map((amount) => compareDay(total('sodium', amount), 0, sodium).status)).toEqual(['on_track', 'on_track', 'too_much']);
  });
  it('is never said about one meal', () => {
    expect(compareMeal(total('iron', 0.1), iron, 33).status).toBe('on_track');
    expect(compareMeal(total('iron', 3), iron, 50).percent).toBeCloseTo(33.33);
  });
  it('puts the biggest gap first and missing data last', () => {
    const rows = [compareDay(total('zinc', 9), 0, target('zinc', 10, 6)), compareDay(total('calcium', null, false), 0, target('calcium', 1000, 840)), compareDay(total('iron', 7), 0, iron), compareDay(total('fibre', 5), 0, target('fibre', 25, null))];
    expect(sortGaps(rows).map(({ key }) => key)).toEqual(['fibre', 'iron', 'zinc', 'calcium']);
  });
});

it('names the plant in a food', () => {
  const plant = (name: string, foodGroup: string) => plantOf({ name, foodGroup });
  expect([plant('Onion, brown, fresh, raw', 'Vegetables and pulses'), plant('Tomato, in tomato juice, canned', 'Vegetables and pulses'), plant('Bean, black, seed, dry', 'Cereals'), plant('Tofu, soy bean curd, firm', 'Vegetables and pulses'), plant('Nut, walnut, kernel', 'Nuts and seeds'), plant('Raisin, dried', 'Fruit'), plant('Rice, brown, raw', 'Cereals'), plant('Pasta, wholemeal wheat flour, dry', 'Cereals'), plant('Asparagus, raw', 'Vegetables and pulses')])
    .toEqual(['onion', 'tomato', 'black bean', 'soy bean', 'walnut', 'grape', 'rice', 'wheat', 'asparagus']);
  expect([plant('Rice, white, raw', 'Cereals'), plant('Juice, lime', 'Fruit'), plant('Herb, basil, dried', 'Salt, stock, herbs and spices'), plant('Beef, mince', 'Meat'), plant('Mixed vegetables, frozen', 'Vegetables and pulses')]).toEqual([null, null, null, null, null]);
});

it('picks up to three ideas, with one for a recipe first', () => {
  const idea = (kind: Idea['kind'], sourceFoodId: string, percent: number): Idea => ({ kind, name: sourceFoodId, source: 'nzfcd', sourceFoodId, recipes: ['A'], grams: 10, share: 1, what: '', amount: 1, percent });
  expect(pickIdeas([idea('eat', 'a', 50), idea('eat', 'b', 40), idea('eat', 'c', 30), idea('add', 'd', 5), idea('add', 'e', 2)]).map(({ name }) => name)).toEqual(['d', 'a', 'b']);
  expect(pickIdeas([idea('add', 'e', 2.9), idea('swap', 'f', -10)])).toEqual([]);
  expect(describeIdea({ ...idea('swap', 'lentils', 5), share: 0.5, what: 'the mince', recipes: ['A', 'B', 'C'] })).toBe('Swap half of the mince for lentils in A, B and C');
  expect(describeIdea({ ...idea('add', 'peas', 5), recipes: ['A', 'B', 'C'] }, 3)).toBe('Add 10 g of peas to every portion');
  expect([describeGain(0.004, 'g'), describeGain(1.24, 'mg')]).toEqual(['Under 0.01 g more', 'About 1.2 mg more']);
  expect([plainName('Cheese, Cheddar, Tasty, composite'), plainName('Nut, almond, raw'), plainName('Honey')]).toEqual(['Cheese', 'almond', 'Honey']);
  expect([showPercent(0.4), showPercent(99.6), showPercent(100)]).toEqual(['under 1%', '99%', '100%']);
});

// Made-up values. Names and ids match the foods that are suggested.
const every = Object.keys(NUTRIENTS) as Nutrient[];
const food = (id: string, name: string, foodGroup: string, values: Partial<Record<Nutrient, string>>): PackedFood => ({
  id, name, otherNames: '', group: foodGroup, ediblePercent: '100', measures: [],
  values: every.map((nutrient) => ({ nutrient, amount: values[nutrient] ?? '0', unit: NUTRIENTS[nutrient].unit, kind: 'value' as const, code: '' })),
});
const pack: FoodPack = { format: 1, sources: [{ source: 'nzfcd', release: 'one', retention: [], foods: [
  food('T1', 'Tomato, red, raw', 'Vegetables and pulses', { iron: '1' }), food('T2', 'Rice, white, dry, raw', 'Cereals', { iron: '0.5', magnesium: '20' }), food('T3', 'Milk, plain', 'Dairy', { calcium: '120' }),
  food('X1238', 'Spinach, frozen', 'Vegetables and pulses', { iron: '3.5', calcium: '500' }), food('E1079', 'Rice, brown, raw', 'Cereals', { iron: '0.5', magnesium: '120' }), food('Q10005', 'Nut, Brazil nut', 'Nuts and seeds', { selenium: '9000', magnesium: '300' }),
  food('Q1025', 'Nut, almonds', 'Nuts and seeds', { iron: '8', magnesium: '280' }),
] }] };
const idOf = async (query: string) => (await searchFoods({ query }))[0]!.id;
const confirmAll = async (recipeId: string) => { for (const line of (await getRecipeAmounts(recipeId)).lines) await setIngredientMatch({ ingredientId: line.ingredientId, canned: line.canned, foodId: line.match.food!.id }); };

describe('the average day', () => {
  beforeEach(async () => {
    await emptyDatabase();
    await importFoodData(gzipSync(JSON.stringify(pack)));
    await setNutritionProfile({ dateOfBirth: `${Number(todayInNz().slice(0, 4)) - 35}-01-01`, sex: 'female' });
    // The whole batch has 2,800 g tomato (28 mg iron) and 700 g rice (3.5 mg iron, 140 mg magnesium).
    const red = await addRecipe({ name: 'Red rice', servings: 4, ingredients: [{ name: 'Tomatoes', quantity: 2800, unit: 'g' }, { name: 'White rice', quantity: 700, unit: 'g' }] });
    const plain = await addRecipe({ name: 'Plain rice', servings: 2, ingredients: [{ name: 'White rice', quantity: 350, unit: 'g' }] });
    await confirmAll(red.id);
    await updateRotation({ action: 'set_order', slots: [{ recipeId: red.id, portions: 4 }, { recipeId: plain.id, portions: 4 }], thisWeek: 1 });
  });
  const row = async (period: 'week' | 'rotation', key: NutritionRow) => (await getAverageDay({ period })).gaps.find((gap) => gap.key === key)!;

  it('compares an average meal until you say the rest is there', async () => {
    const day = await getAverageDay({ period: 'week' });
    expect(day.basis).toBe('meal');
    // 31.5 mg over 4 portions, against 33% of 18 mg.
    expect((await row('week', 'iron')).total).toBeCloseTo(7.875);
    expect((await row('week', 'iron')).goal).toBeCloseTo(5.94);
    expect(day.gaps.some(({ status }) => status === 'likely_low')).toBe(false);
    expect(day.gaps.flatMap(({ ideas }) => ideas).some(({ kind }) => kind === 'eat')).toBe(false);
  });
  it('counts two prepped meals a day until you change it, and follows the setting', async () => {
    await setDietSettings({ coversMost: true });
    // 31.5 mg over 4 portions is 7.875 mg each. The average need is 8 mg.
    expect(await row('week', 'iron')).toMatchObject({ status: 'on_track', total: expect.closeTo(15.75) });
    await setDietSettings({ mealsPerDay: 1 });
    expect(await getAverageDay({ period: 'week' })).toMatchObject({ mealsPerDay: 1 });
    expect(await row('week', 'iron')).toMatchObject({ status: 'likely_low', total: expect.closeTo(7.875) });
  });
  it('averages the portions across the rotation, weighted by how many each batch makes', async () => {
    await setDietSettings({ coversMost: true });
    // The second recipe is scaled from 2 servings to 4 portions: 700 g rice, 3.5 mg. So 35 mg over 8 portions, twice a day.
    const both = await getAverageDay({ period: 'rotation' });
    expect([both.weeks, both.gaps.find(({ key }) => key === 'iron')!.total]).toEqual([2, 8.75]);
    expect(both.gaps.find(({ key }) => key === 'iron')!.from.contributors.map(({ name }) => name)).toEqual(['Tomatoes', 'White rice']);
    // With 2 portions of plain rice, 33.25 mg over 6 portions.
    const [red, plain] = both.batches;
    await updateRotation({ action: 'set_order', slots: [{ recipeId: red!.recipeId, portions: 4 }, { recipeId: plain!.recipeId, portions: 2 }], thisWeek: 1 });
    expect((await row('rotation', 'iron')).total).toBeCloseTo((33.25 / 6) * 2);
  });
  it('gives the same day and the same suggestions however many portions a batch makes', async () => {
    await setDietSettings({ coversMost: true, mealsPerDay: 1 });
    const four = await row('week', 'iron');
    const { recipeId } = (await getAverageDay({ period: 'week' })).batches[0]!;
    await updateRotation({ action: 'set_order', slots: [{ recipeId, portions: 8 }], thisWeek: 1 });
    const eight = await row('week', 'iron');
    expect(eight.total).toBeCloseTo(four.total);
    expect(eight.ideas.map(({ sourceFoodId }) => sourceFoodId)).toEqual(four.ideas.map(({ sourceFoodId }) => sourceFoodId));
    expect(eight.ideas[0]!.amount).toBeCloseTo(four.ideas[0]!.amount);
  });
  it('adds regular foods and supplements, apart', async () => {
    await setDietSettings({ coversMost: true });
    await saveRegularFood(null, { foodId: await idOf('milk'), quantity: 250, timesPerWeek: 7 });
    await saveSupplement(null, { name: 'Calcium', timesPerWeek: 7, doses: [{ nutrient: 'calcium', amount: 600, unit: 'mg' }] });
    expect(await row('week', 'calcium')).toMatchObject({ status: 'on_track', food: 300, supplements: 600, total: 900 });
  });
  it('suggests foods and swaps that fit, with their effect worked out from the database', async () => {
    await setDietSettings({ coversMost: true, mealsPerDay: 1 });
    const { ideas } = await row('week', 'iron');
    // 60 g of spinach in the day's one portion is 2.1 mg. 30 g of almonds 3 times is 7.2 mg over 7 days.
    expect(ideas.map((idea) => [idea.kind, idea.sourceFoodId, idea.recipes])).toEqual([['add', 'X1238', ['Red rice']], ['eat', 'Q1025', []]]);
    expect(ideas.map(({ amount }) => amount)).toEqual([expect.closeTo(2.1), expect.closeTo(7.2 / 7)]);
    // Swapping the 175 g of rice in a portion gains 100 mg per 100 g.
    const swap = (await row('week', 'magnesium')).ideas[0]!;
    expect([describeIdea(swap), swap.amount]).toEqual(['Swap white rice for brown rice in Red rice', expect.closeTo(175)]);
    // Two portions a day double what a recipe change adds.
    await setDietSettings({ mealsPerDay: 2 });
    expect((await row('week', 'magnesium')).ideas[0]!.amount).toBeCloseTo(350);
  });
  it('does not suggest spinach for calcium, as little of it is absorbed', async () => {
    await setDietSettings({ coversMost: true });
    expect(await row('week', 'calcium')).toMatchObject({ status: 'likely_low', ideas: [] });
  });
  it('does not suggest what you already eat, or anything that takes you over a limit', async () => {
    await setDietSettings({ coversMost: true, mealsPerDay: 1 });
    // 10 g of these nuts 3 times a week is 386 µg of selenium a day, over the 330 µg limit.
    expect((await getAverageDay({ period: 'week' })).gaps.flatMap(({ ideas }) => ideas).some(({ sourceFoodId }) => sourceFoodId === 'Q10005')).toBe(false);
    await saveRegularFood(null, { foodId: await idOf('almonds'), quantity: 1, timesPerWeek: 1 });
    expect((await row('week', 'iron')).ideas.map(({ sourceFoodId }) => sourceFoodId)).toEqual(['X1238']);
  });
  it('does not guess about a recipe with no ingredients', async () => {
    await setDietSettings({ coversMost: true });
    const empty = await addRecipe({ name: 'Mystery', servings: 4 });
    const red = (await getAverageDay({ period: 'week' })).batches[0]!;
    await updateRotation({ action: 'set_order', slots: [{ recipeId: red.recipeId, portions: 4 }, { recipeId: empty.id, portions: 4 }], thisWeek: 1 });
    const day = await getAverageDay({ period: 'rotation' });
    expect([day.coverage, day.emptyRecipes, new Set(day.gaps.map(({ status }) => status))]).toEqual([0.5, ['Mystery'], new Set(['not_enough_data'])]);
    expect(day.gaps.flatMap(({ ideas }) => ideas)).toEqual([]);
  });
  it('copes with a week off, and with no targets', async () => {
    await updateRotation({ action: 'skip', week: weekStart(todayInNz()) });
    const day = await getAverageDay({ period: 'week' });
    expect([day.batches, day.coverage, day.plants]).toEqual([[], 0, { perWeek: 0, names: [] }]);
    await emptyDatabase();
    expect(await getAverageDay({ period: 'rotation' })).toMatchObject({ who: null, gaps: [], limits: [], batches: [] });
  });
  it('counts meal prep towards limits, even before you tick the box', async () => {
    await saveSupplement(null, { name: 'Iron', timesPerWeek: 7, doses: [{ nutrient: 'iron', amount: 42, unit: 'mg' }] });
    expect((await getAverageDay({ period: 'week' })).limits).toMatchObject([{ nutrient: 'iron', food: expect.closeTo(15.75), supplements: 42 }]);
  });
  it('counts plants per week', async () => {
    expect((await getAverageDay({ period: 'rotation' })).plants).toEqual({ perWeek: 0.5, names: ['tomato'] });
  });
});
