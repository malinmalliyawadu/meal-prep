import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDay } from '../src/domain/dates';
import type { Meal } from '../src/domain/meals';
import { addLeftovers, correctPortions, getMealPlan, getMeals, listBatches, markMeal, setMealBatch, type MealView } from '../src/services/batches';
import { getCookLog, logCook, setCookArchived, updateCook } from '../src/services/cook-log';
import { addRecipe } from '../src/services/recipes';
import { updateRotation } from '../src/services/rotation';
import { emptyDatabase } from './helpers';

/** Early afternoon in New Zealand on that date. 28 December 2026 is a Monday. */
const goTo = (date: string) => vi.setSystemTime(new Date(`${date}T00:00:00Z`));
beforeEach(async () => { vi.useFakeTimers({ toFake: ['Date'] }); goTo('2026-12-28'); await emptyDatabase(); });
afterEach(() => void vi.useRealTimers());

const recipe = async (name: string) => (await addRecipe({ name, servings: 4 })).id;
const leftovers = async (name: string, portionsLeft: number, useFor = {}) => (await addLeftovers({ recipeId: await recipe(name), portionsLeft, useFor })).id;
const show = ({ status, batch }: MealView) => [status, batch?.recipe.name ?? null];
const between = async (from: string, to: string, meal?: Meal) => (await getMeals(from, to)).filter((item) => !meal || item.meal === meal).map(show);
const left = async () => Object.fromEntries((await listBatches({ finished: true })).map((batch) => [batch.recipe.name, batch.left]));
const upcoming = async (meal: Meal, days = 7) => { const plan = await getMealPlan({ days }); return [plan[meal], ...plan.coming.map((day) => day[meal])].map(({ batch }) => batch?.recipe.name ?? null); };

describe('switching', () => {
  it('changes one meal mid-week and keeps the days before', async () => {
    await leftovers('Curry', 4, { lunch: 'now' });
    await leftovers('Stew', 6, { dinner: 'now' });
    const pie = await leftovers('Pie', 5);
    goTo('2026-12-30');
    const { before, after } = await setMealBatch({ meal: 'lunch', current: pie });
    expect([before.current?.recipe.name, after.current?.recipe.name]).toEqual(['Curry', 'Pie']);
    expect(await between('2026-12-28', '2026-12-31', 'lunch')).toEqual([['assumed', 'Curry'], ['assumed', 'Curry'], ['planned', 'Pie'], ['planned', 'Pie']]);
    expect(await between('2026-12-28', '2026-12-31', 'dinner')).toEqual([['assumed', 'Stew'], ['assumed', 'Stew'], ['planned', 'Stew'], ['planned', 'Stew']]);
    expect(await left()).toEqual({ Curry: 2, Stew: 4, Pie: 5 });
  });
  it('starts tomorrow when today is already marked', async () => {
    await leftovers('Curry', 4, { lunch: 'now' });
    const pie = await leftovers('Pie', 5);
    await markMeal({ meal: 'lunch', status: 'eaten' });
    await setMealBatch({ meal: 'lunch', current: pie });
    expect(await upcoming('lunch', 3)).toEqual(['Curry', 'Pie', 'Pie']);
  });
  it('refuses an empty or unknown batch, or the same one twice', async () => {
    const curry = await leftovers('Curry', 1, { lunch: 'now' });
    await expect(setMealBatch({ meal: 'lunch', next: curry })).rejects.toMatchObject({ code: 'invalid', message: expect.stringMatching(/different batch/) });
    await expect(setMealBatch({ meal: 'lunch', current: '00000000-0000-4000-8000-000000000000' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(setMealBatch({ meal: 'lunch' })).rejects.toMatchObject({ code: 'invalid' });
    await markMeal({ meal: 'lunch', status: 'eaten' });
    await expect(setMealBatch({ meal: 'dinner', current: curry })).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/no portions of Curry left/) });
  });
});

describe('running out', () => {
  it('moves that meal to its next batch, then says there is none and when to cook', async () => {
    const soup = await recipe('Soup');
    await updateRotation({ action: 'set_order', slots: [{ recipeId: soup, portions: 5 }] });
    await leftovers('Curry', 2, { lunch: 'now' });
    await leftovers('Pie', 1, { lunch: 'next' });
    await leftovers('Stew', 10, { dinner: 'now' });
    expect(await upcoming('lunch', 5)).toEqual(['Curry', 'Curry', 'Pie', null, null]);
    const plan = await getMealPlan();
    // Thursday's lunch has nothing, so Wednesday is the last day to cook.
    expect(plan).toMatchObject({ cook: { cookOn: '2026-12-30', neededFor: { date: '2026-12-31', meal: 'lunch' } }, nextRecipe: { portions: 5, recipe: { name: 'Soup' } } });
    goTo('2026-12-30');
    expect((await getMealPlan()).lunch).toMatchObject({ status: 'planned', batch: { recipe: { name: 'Pie' }, left: 1 }, next: null });
    goTo('2027-01-02');
    expect(await getMealPlan()).toMatchObject({ lunch: { status: 'no_batch', batch: null }, dinner: { batch: { recipe: { name: 'Stew' }, left: 5 } }, cook: { cookOn: '2027-01-02' } });
    expect(await between('2026-12-30', '2027-01-01', 'lunch')).toEqual([['assumed', 'Pie'], ['not_recorded', null], ['not_recorded', null]]);
  });
  it('counts a batch nobody has chosen before asking you to cook', async () => {
    await leftovers('Curry', 1, { lunch: 'now' });
    await leftovers('Stew', 4, { dinner: 'now' });
    await leftovers('Pie', 2);
    const plan = await getMealPlan();
    expect(plan.coming[0]!.lunch.status).toBe('no_batch');
    // Pie covers Tuesday and Wednesday lunch, so Thursday lunch is the first gap.
    expect(plan.cook).toEqual({ cookOn: '2026-12-30', neededFor: { date: '2026-12-31', meal: 'lunch' } });
  });
  it('asks for dinner to be cooked that day', async () => {
    await leftovers('Curry', 5, { lunch: 'now' });
    await leftovers('Stew', 2, { dinner: 'now' });
    expect((await getMealPlan()).cook).toEqual({ cookOn: '2026-12-30', neededFor: { date: '2026-12-30', meal: 'dinner' } });
  });
  it('undoing the last portion on the same day brings the batch back', async () => {
    const curry = await leftovers('Curry', 1, { lunch: 'now' });
    await leftovers('Pie', 2, { lunch: 'next' });
    await markMeal({ meal: 'lunch', status: 'eaten' });
    expect((await getMealPlan()).lunch).toMatchObject({ status: 'eaten', batch: { id: curry, left: 0 }, current: { recipe: { name: 'Pie' } }, next: null });
    await markMeal({ meal: 'lunch', status: 'clear' });
    expect((await getMealPlan()).lunch).toMatchObject({ status: 'planned', current: { id: curry, left: 1 }, next: { recipe: { name: 'Pie' } } });
  });
});

describe('one batch for both meals', () => {
  it('uses two portions a day, and lunch gets the last one', async () => {
    await leftovers('Curry', 5, { lunch: 'now', dinner: 'now' });
    await leftovers('Pie', 3, { dinner: 'next' });
    expect(await upcoming('lunch', 5)).toEqual(['Curry', 'Curry', 'Curry', null, null]);
    expect(await upcoming('dinner', 5)).toEqual(['Curry', 'Curry', 'Pie', 'Pie', 'Pie']);
    goTo('2026-12-30');
    expect(await left()).toEqual({ Curry: 1, Pie: 3 });
    expect((await getMealPlan()).dinner).toMatchObject({ batch: { recipe: { name: 'Pie' } }, current: { recipe: { name: 'Pie' } } });
  });
  it('keeps the next batch when it is shared too', async () => {
    const curry = await leftovers('Curry', 2, { lunch: 'now', dinner: 'now' });
    const pie = await leftovers('Pie', 2, { lunch: 'next', dinner: 'next' });
    expect([await upcoming('lunch', 3), await upcoming('dinner', 3)]).toEqual([['Curry', 'Pie', null], ['Curry', 'Pie', null]]);
    expect((await getMealPlan()).lunch).toMatchObject({ current: { id: curry }, next: { id: pie } });
  });
});

it('leftovers of one portion last one meal', async () => {
  await leftovers('Curry', 1, { lunch: 'now' });
  expect(await listBatches()).toMatchObject([{ leftovers: true, cookedOn: null, made: 1, left: 1 }]);
  expect(await upcoming('lunch', 2)).toEqual(['Curry', null]);
  expect(await getCookLog()).toEqual([]);
  goTo('2026-12-29');
  expect(await listBatches()).toEqual([]);
  expect(await left()).toEqual({ Curry: 0 });
});

describe('marking meals', () => {
  it('skipping uses no portion, today or ahead', async () => {
    await leftovers('Curry', 2, { lunch: 'now' });
    await markMeal({ meal: 'lunch', status: 'skipped' });
    await markMeal({ meal: 'lunch', date: '2026-12-30', status: 'skipped' });
    expect(await between('2026-12-28', '2027-01-01', 'lunch')).toEqual([['skipped', null], ['planned', 'Curry'], ['skipped', null], ['planned', 'Curry'], ['no_batch', null]]);
    goTo('2026-12-31');
    expect(await left()).toEqual({ Curry: 1 });
  });
  it('swapping takes a portion from the other batch, for that meal only', async () => {
    const curry = await leftovers('Curry', 3, { lunch: 'now' });
    const pie = await leftovers('Pie', 2);
    await expect(markMeal({ meal: 'lunch', status: 'swapped', batchId: curry })).rejects.toMatchObject({ message: expect.stringMatching(/already planned/) });
    const { before, after } = await markMeal({ meal: 'lunch', status: 'swapped', batchId: pie });
    expect([show(before), show(after)]).toEqual([['planned', 'Curry'], ['swapped', 'Pie']]);
    expect(await left()).toEqual({ Curry: 3, Pie: 1 });
    expect(await upcoming('lunch', 2)).toEqual(['Pie', 'Curry']);
    // Trying again changes nothing.
    await markMeal({ meal: 'lunch', status: 'swapped', batchId: pie });
    expect(await left()).toEqual({ Curry: 3, Pie: 1 });
  });
  it('corrects past days and puts portions back', async () => {
    await leftovers('Curry', 4, { lunch: 'now' });
    const pie = await leftovers('Pie', 2);
    goTo('2026-12-31');
    expect(await left()).toEqual({ Curry: 1, Pie: 2 });
    const { before, after } = await markMeal({ meal: 'lunch', date: '2026-12-29', status: 'skipped' });
    expect([before.status, after.status]).toEqual(['assumed', 'skipped']);
    await markMeal({ meal: 'lunch', date: '2026-12-30', status: 'swapped', batchId: pie });
    await markMeal({ meal: 'lunch', date: '2026-12-28', status: 'eaten' });
    expect(await left()).toEqual({ Curry: 3, Pie: 1 });
    expect(await between('2026-12-28', '2026-12-31', 'lunch')).toEqual([['eaten', 'Curry'], ['skipped', null], ['swapped', 'Pie'], ['planned', 'Curry']]);
    // A day before there were any batches can be filled in too.
    await expect(markMeal({ meal: 'dinner', date: '2026-12-25', status: 'eaten' })).rejects.toMatchObject({ message: expect.stringMatching(/Say which batch/) });
    expect(show((await markMeal({ meal: 'dinner', date: '2026-12-25', status: 'eaten', batchId: pie })).after)).toEqual(['eaten', 'Pie']);
    await expect(markMeal({ meal: 'dinner', date: '2026-12-26', status: 'eaten', batchId: pie })).rejects.toMatchObject({ code: 'conflict' });
  });
  it('refuses to eat in the future or before the cook', async () => {
    const { batch } = await logCook({ recipeId: await recipe('Curry'), portions: 4 });
    await expect(markMeal({ meal: 'lunch', date: '2026-12-29', status: 'eaten', batchId: batch!.id })).rejects.toMatchObject({ message: expect.stringMatching(/only be skipped/) });
    await expect(markMeal({ meal: 'lunch', date: '2026-12-27', status: 'eaten', batchId: batch!.id })).rejects.toMatchObject({ message: expect.stringMatching(/cooked on 28 December 2026/) });
    await expect(markMeal({ meal: 'lunch', status: 'swapped' })).rejects.toMatchObject({ message: expect.stringMatching(/Say which batch/) });
  });
});

describe('correcting portions', () => {
  it('sets what is left now, and later meals count down from there', async () => {
    const curry = await leftovers('Curry', 4, { lunch: 'now' });
    goTo('2026-12-30');
    const { before, after } = await correctPortions({ batchId: curry, portionsLeft: 5 });
    expect([before.left, after.left]).toEqual([2, 5]);
    goTo('2026-12-31');
    expect(await left()).toEqual({ Curry: 4 });
    await correctPortions({ batchId: curry, portionsLeft: 0 });
    expect((await getMealPlan()).lunch.status).toBe('no_batch');
    await expect(correctPortions({ batchId: curry, portionsLeft: -1 })).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('cooks and batches', () => {
  it('logging a cook makes one batch, however many times it is sent', async () => {
    const recipeId = await recipe('Curry');
    const tries = await Promise.all([1, 2, 3].map(() => logCook({ recipeId, portions: 6 })));
    expect(tries.map(({ alreadyLogged }) => alreadyLogged).sort()).toEqual([false, true, true]);
    expect(new Set(tries.map(({ batch }) => batch!.id)).size).toBe(1);
    expect(await listBatches()).toMatchObject([{ made: 6, left: 6, cookedOn: '2026-12-28', leftovers: false }]);
    expect(await getCookLog()).toHaveLength(1);
    goTo('2026-12-29');
    expect((await logCook({ recipeId })).alreadyLogged).toBe(false);
    expect(await listBatches()).toHaveLength(2);
  });
  it('uses the portions set in the rotation when none are given', async () => {
    const recipeId = await recipe('Curry');
    await updateRotation({ action: 'set_order', slots: [{ recipeId, portions: 6 }] });
    expect(await logCook({ recipeId })).toMatchObject({ cook: { portions: 6 }, batch: { left: 6 } });
  });
  it('follows a corrected, removed or restored cook', async () => {
    const { cook } = await logCook({ recipeId: await recipe('Curry'), portions: 4, useFor: { lunch: 'now' } });
    goTo('2026-12-30');
    await updateCook(cook.id, { portions: 6 });
    expect(await left()).toEqual({ Curry: 4 });
    await expect(updateCook(cook.id, { portions: 1 })).rejects.toMatchObject({ code: 'conflict' });
    await expect(updateCook(cook.id, { portions: null })).rejects.toMatchObject({ code: 'invalid' });
    await updateCook(cook.id, { notes: 'Fine' });
    await setCookArchived(cook.id, true);
    expect(await getMealPlan()).toMatchObject({ lunch: { status: 'no_batch' }, batches: [] });
    expect(await between('2026-12-28', '2026-12-29', 'lunch')).toEqual([['assumed', 'Curry'], ['assumed', 'Curry']]);
    await setCookArchived(cook.id, false);
    expect((await getMealPlan()).lunch).toMatchObject({ status: 'planned', batch: { left: 4 } });
  });
});

it('changes day at midnight in New Zealand', async () => {
  vi.setSystemTime(new Date('2026-12-28T10:59:00Z'));
  await leftovers('Curry', 3, { lunch: 'now' });
  expect((await getMealPlan()).lunch).toMatchObject({ date: '2026-12-28', batch: { left: 3 } });
  vi.setSystemTime(new Date('2026-12-28T11:01:00Z'));
  expect((await getMealPlan()).lunch).toMatchObject({ date: '2026-12-29', batch: { left: 2 } });
  expect(formatDay('2026-12-28')).toBe('Monday 28 December');
});

it('reading never saves anything, and changes sent together both count', async () => {
  const curry = await leftovers('Curry', 4, { lunch: 'now', dinner: 'now' });
  goTo('2026-12-29');
  const first = await getMealPlan();
  expect(await getMealPlan()).toEqual(first);
  await Promise.all([markMeal({ meal: 'lunch', status: 'eaten' }), markMeal({ meal: 'dinner', status: 'eaten' })]);
  expect((await listBatches({ finished: true })).find(({ id }) => id === curry)).toMatchObject({ left: 0, eaten: 4 });
});
