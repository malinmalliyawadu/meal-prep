import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoodPack, PackedFood } from '../src/domain/food-files';
import { pickIdeas, type Idea } from '../src/domain/food-ideas';
import { barOf, compareDay, compareMeal, sortGaps } from '../src/domain/gaps';
import { NUTRIENTS, type Nutrient } from '../src/domain/nutrients';
import { NUTRITION_ROWS, type NutrientTotal, type NutritionRow } from '../src/domain/nutrition';
import { plantOf } from '../src/domain/plants';
import type { DailyTarget } from '../src/domain/targets';
import { describeGain, describeIdea, showPercent } from '../src/lib/nutrition-text';
import { getAverageDay, plainName } from '../src/services/average-day';
import { addLeftovers, correctPortions, listBatches, markMeal, setMealBatch } from '../src/services/batches';
import { saveRegularFood, saveSupplement, setDietSettings } from '../src/services/diet';
import { importFoodData, searchFoods } from '../src/services/foods';
import { getRecipeAmounts, setIngredientMatch } from '../src/services/ingredient-foods';
import { addRecipe } from '../src/services/recipes';
import { updateRotation } from '../src/services/rotation';
import { setNutritionProfile } from '../src/services/targets';
import { todayInNz } from '../src/domain/dates';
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
  let [red, plain] = ['', ''];
  // Monday, so the whole week is still to come.
  beforeEach(async () => {
    await emptyDatabase();
    // Loaded in real time, because the food list is kept in memory until its import time changes.
    await importFoodData(gzipSync(JSON.stringify(pack)));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-28T00:00:00Z'));
    await setNutritionProfile({ dateOfBirth: `${Number(todayInNz().slice(0, 4)) - 35}-01-01`, sex: 'female' });
    // A portion has 700 g tomato (7 mg iron) and 175 g rice (0.875 mg iron, 35 mg magnesium).
    red = (await addRecipe({ name: 'Red rice', servings: 4, ingredients: [{ name: 'Tomatoes', quantity: 2800, unit: 'g' }, { name: 'White rice', quantity: 700, unit: 'g' }] })).id;
    // Scaled from 2 servings, a portion has 175 g rice.
    plain = (await addRecipe({ name: 'Plain rice', servings: 2, ingredients: [{ name: 'White rice', quantity: 350, unit: 'g' }] })).id;
    await confirmAll(red);
    await updateRotation({ action: 'set_order', slots: [{ recipeId: red, portions: 4 }, { recipeId: plain, portions: 4 }] });
  });
  afterEach(() => void vi.useRealTimers());
  const [RED, PLAIN] = [7.875, 0.875];
  const eat = async (recipeId: string, portionsLeft: number, useFor: object) => (await addLeftovers({ recipeId, portionsLeft, useFor })).id;
  const redAllWeek = () => eat(red, 14, { lunch: 'now', dinner: 'now' });
  const row = async (period: 'week' | 'rotation', key: NutritionRow) => (await getAverageDay({ period })).gaps.find((gap) => gap.key === key)!;
  const ironOn = async (date: string) => (await getAverageDay({ date })).gaps.find((gap) => gap.key === 'iron')!;

  it('works out a day from two different recipes', async () => {
    await setDietSettings({ coversMost: true });
    await eat(red, 4, { lunch: 'now' });
    await eat(plain, 4, { dinner: 'now' });
    await saveRegularFood(null, { foodId: await idOf('milk'), quantity: 250, timesPerWeek: 7 });
    await saveSupplement(null, { name: 'Iron', timesPerWeek: 7, doses: [{ nutrient: 'iron', amount: 5, unit: 'mg' }] });
    const day = await getAverageDay({ date: '2026-12-28' });
    expect(day).toMatchObject({ period: 'day', unknownMeals: 0, days: [{ planned: true, meals: [{ meal: 'lunch', batch: { recipe: { name: 'Red rice' } } }, { meal: 'dinner', batch: { recipe: { name: 'Plain rice' } } }] }] });
    expect(await ironOn('2026-12-28')).toMatchObject({ food: expect.closeTo(RED + PLAIN), supplements: 5, total: expect.closeTo(RED + PLAIN + 5) });
    expect(day.gaps.find(({ key }) => key === 'calcium')!.total).toBeCloseTo(300);
    expect(day.gaps.flatMap(({ ideas }) => ideas)).toEqual([]);
  });
  it('averages the week from eaten and planned days, and labels the planned ones', async () => {
    await setDietSettings({ coversMost: true });
    await redAllWeek();
    const other = await eat(plain, 10, {});
    vi.setSystemTime(new Date('2026-12-30T00:00:00Z'));
    // Red for two days, then plain dinners from Wednesday.
    await setMealBatch({ meal: 'dinner', current: other });
    const { days, unknownMeals } = await getAverageDay({ period: 'week' });
    expect(days.map(({ planned }) => planned)).toEqual([false, false, true, true, true, true, true]);
    expect(unknownMeals).toBe(0);
    expect((await row('week', 'iron')).total).toBeCloseTo((9 * RED + 5 * PLAIN) / 7);
    const each = await Promise.all(days.map(async ({ date }) => (await ironOn(date)).total));
    expect((await row('week', 'iron')).total).toBeCloseTo(each.reduce((sum, amount) => sum + amount, 0) / 7);
  });
  it('treats skipped, empty and unrecorded meals as missing, not zero', async () => {
    await setDietSettings({ coversMost: true });
    await redAllWeek();
    await markMeal({ meal: 'lunch', status: 'skipped' });
    expect(await getAverageDay({ period: 'week' })).toMatchObject({ unknownMeals: 1, coverage: expect.closeTo(13 / 14) });
    expect(await ironOn('2026-12-28')).toMatchObject({ status: 'not_enough_data', from: { coverage: 0.5 } });
    expect((await getAverageDay({ period: 'week' })).days[0]).toMatchObject({ planned: true, protein: null });
    await correctPortions({ batchId: (await listBatches())[0]!.id, portionsLeft: 4 });
    // Four portions of fourteen meals.
    expect(await getAverageDay({ period: 'week' })).toMatchObject({ unknownMeals: 10, coverage: expect.closeTo(4 / 14) });
    expect(new Set((await getAverageDay({ period: 'week' })).gaps.map(({ status }) => status))).toEqual(new Set(['not_enough_data']));
  });
  it('compares an average meal until you say the rest is there', async () => {
    await redAllWeek();
    const day = await getAverageDay({ period: 'week' });
    expect(day.basis).toBe('meal');
    // Against 33% of 18 mg.
    expect((await row('week', 'iron')).total).toBeCloseTo(RED);
    expect((await row('week', 'iron')).goal).toBeCloseTo(5.94);
    expect(day.gaps.some(({ status }) => status === 'likely_low')).toBe(false);
    expect(day.gaps.flatMap(({ ideas }) => ideas).some(({ kind }) => kind === 'eat')).toBe(false);
  });
  it('averages the portions across the rotation, weighted by how many each recipe makes', async () => {
    await setDietSettings({ coversMost: true });
    const both = (await row('rotation', 'iron'));
    expect(both.total).toBeCloseTo(((4 * RED + 4 * PLAIN) / 8) * 2);
    expect(both.from.contributors.map(({ name }) => name)).toEqual(['Tomatoes', 'White rice']);
    await updateRotation({ action: 'set_order', slots: [{ recipeId: red, portions: 4 }, { recipeId: plain, portions: 2 }] });
    expect((await row('rotation', 'iron')).total).toBeCloseTo(((4 * RED + 2 * PLAIN) / 6) * 2);
  });
  it('adds regular foods and supplements, apart', async () => {
    await setDietSettings({ coversMost: true });
    await redAllWeek();
    await saveRegularFood(null, { foodId: await idOf('milk'), quantity: 250, timesPerWeek: 7 });
    await saveSupplement(null, { name: 'Calcium', timesPerWeek: 7, doses: [{ nutrient: 'calcium', amount: 600, unit: 'mg' }] });
    expect(await row('week', 'calcium')).toMatchObject({ status: 'on_track', food: 300, supplements: 600, total: 900 });
  });
  it('suggests foods and swaps that fit, with their effect worked out from the database', async () => {
    await setDietSettings({ coversMost: true });
    await eat(plain, 14, { lunch: 'now', dinner: 'now' });
    const { ideas } = await row('week', 'iron');
    // 30 g of almonds 3 times is 7.2 mg over 7 days.
    expect(ideas.find(({ kind }) => kind === 'eat')).toMatchObject({ sourceFoodId: 'Q1025', amount: expect.closeTo(7.2 / 7) });
    // Swapping the 175 g of rice in both portions gains 100 mg per 100 g.
    const swap = (await row('week', 'magnesium')).ideas[0]!;
    expect([describeIdea(swap), swap.amount]).toEqual(['Swap white rice for brown rice in Plain rice', expect.closeTo(350)]);
  });
  it('does not suggest spinach for calcium, as little of it is absorbed', async () => {
    await setDietSettings({ coversMost: true });
    await redAllWeek();
    expect(await row('week', 'calcium')).toMatchObject({ status: 'likely_low', ideas: [] });
  });
  it('does not suggest what you already eat, or anything that takes you over a limit', async () => {
    await setDietSettings({ coversMost: true });
    await eat(plain, 14, { lunch: 'now', dinner: 'now' });
    // 10 g of these nuts 3 times a week is 386 µg of selenium a day, over the 330 µg limit.
    expect((await getAverageDay({ period: 'week' })).gaps.flatMap(({ ideas }) => ideas).some(({ sourceFoodId }) => sourceFoodId === 'Q10005')).toBe(false);
    await saveRegularFood(null, { foodId: await idOf('almonds'), quantity: 1, timesPerWeek: 1 });
    expect((await row('week', 'iron')).ideas.some(({ sourceFoodId }) => sourceFoodId === 'Q1025')).toBe(false);
  });
  it('does not guess about a recipe with no ingredients', async () => {
    await setDietSettings({ coversMost: true });
    const empty = await addRecipe({ name: 'Mystery', servings: 4 });
    await eat(red, 7, { lunch: 'now' });
    await eat(empty.id, 7, { dinner: 'now' });
    const day = await getAverageDay({ period: 'week' });
    expect([day.coverage, day.emptyRecipes, new Set(day.gaps.map(({ status }) => status))]).toEqual([0.5, ['Mystery'], new Set(['not_enough_data'])]);
    expect(day.gaps.flatMap(({ ideas }) => ideas)).toEqual([]);
  });
  it('copes with no batches, and with no targets', async () => {
    const day = await getAverageDay({ period: 'week' });
    expect([day.batches, day.coverage, day.plants, day.unknownMeals]).toEqual([[], 0, [], 14]);
    await emptyDatabase();
    expect(await getAverageDay({ period: 'rotation' })).toMatchObject({ who: null, gaps: [], limits: [], batches: [] });
  });
  it('counts meal prep towards limits, even before you tick the box', async () => {
    await redAllWeek();
    await saveSupplement(null, { name: 'Iron', timesPerWeek: 7, doses: [{ nutrient: 'iron', amount: 42, unit: 'mg' }] });
    expect((await getAverageDay({ period: 'week' })).limits).toMatchObject([{ nutrient: 'iron', food: expect.closeTo(2 * RED), supplements: 42 }]);
  });
  it('lists the plants eaten', async () => {
    expect((await getAverageDay({ period: 'rotation' })).plants).toEqual(['tomato']);
  });
});
