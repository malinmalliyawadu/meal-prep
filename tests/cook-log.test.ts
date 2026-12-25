import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../src/db';
import { seed } from '../src/db/seed';
import { describeCooks } from '../src/domain/cooks';
import { addDays, formatDate, todayInNz } from '../src/domain/dates';
import { getCook, getCookLog, getCookStats, logCook, setCookArchived, updateCook } from '../src/services/cook-log';
import { addRecipe, getRecipe, searchRecipes, setRecipeArchived } from '../src/services/recipes';
import { emptyDatabase } from './helpers';

beforeEach(emptyDatabase);
const makeRecipe = async (name = 'Curry') => (await addRecipe({ name, servings: 4 })).id;
const today = todayInNz();

describe('dates', () => {
  it('uses the New Zealand day, in summer and winter time', () => {
    expect(todayInNz(new Date('2026-12-25T10:59:00Z'))).toBe('2026-12-25');
    expect(todayInNz(new Date('2026-12-25T11:01:00Z'))).toBe('2026-12-26');
    expect(todayInNz(new Date('2026-07-01T11:59:00Z'))).toBe('2026-07-01');
    expect(todayInNz(new Date('2026-07-01T12:01:00Z'))).toBe('2026-07-02');
  });
  it('steps and formats days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(formatDate('2026-12-05')).toBe('5 December 2026');
  });
});

describe('logging a cook', () => {
  it('defaults to today and returns the new count', async () => {
    const recipeId = await makeRecipe();
    const { cook, stats } = await logCook({ recipeId });
    expect(cook).toMatchObject({ recipeId, recipeName: 'Curry', cookedOn: today, rating: null, notes: '' });
    expect(stats).toEqual({ timesMade: 1, lastMade: today, lastMadeNote: null, lastRating: null });
  });
  it('takes the latest date and rating, not the last one typed in', async () => {
    const recipeId = await makeRecipe();
    await logCook({ recipeId, cookedOn: '2026-03-10', rating: 'love', notes: 'More lime', portions: 6 });
    await logCook({ recipeId, cookedOn: '2026-01-02', rating: 'not_again' });
    expect(await getCookStats(recipeId)).toMatchObject({ timesMade: 2, lastMade: '2026-03-10', lastRating: 'love' });
    expect((await getCookLog({ recipeId })).map((cook) => cook.cookedOn)).toEqual(['2026-03-10', '2026-01-02']);
  });
  it.each([
    [{ cookedOn: addDays(today, 1) }, /cookedOn: Use a date up to today/], [{ cookedOn: '2026-02-30' }, /real date/],
    [{ rating: 'amazing' }, /rating/], [{ portions: 0 }, /portions/], [{ stars: 5 }, /stars/],
  ])('explains what is wrong with %j', async (extra, message) => {
    await expect(logCook({ recipeId: await makeRecipe(), ...extra } as never)).rejects.toMatchObject({ code: 'invalid', message: expect.stringMatching(message) });
    expect(await getCookLog()).toHaveLength(0);
  });
  it('says when the recipe or entry does not exist', async () => {
    const nobody = '00000000-0000-4000-8000-000000000000';
    await expect(logCook({ recipeId: nobody })).rejects.toMatchObject({ code: 'not_found' });
    for (const id of ['nope', nobody]) {
      await expect(getCook(id)).rejects.toMatchObject({ code: 'not_found' });
      await expect(updateCook(id, { notes: 'x' })).rejects.toMatchObject({ code: 'not_found' });
      await expect(setCookArchived(id, true)).rejects.toMatchObject({ code: 'not_found' });
    }
  });
});

describe('changing an entry', () => {
  it('returns before and after, and leaves other fields alone', async () => {
    const { cook } = await logCook({ recipeId: await makeRecipe(), rating: 'good', notes: 'Fine' });
    const { before, after } = await updateCook(cook.id, { rating: 'love' });
    expect(before).toEqual(cook);
    expect(after).toEqual({ ...cook, rating: 'love' });
    expect((await updateCook(cook.id, {})).after).toEqual(after);
  });
  it('fills in the missing date on the seeded cook', async () => {
    await seed(getDb());
    const [entry] = await getCookLog();
    expect(entry).toMatchObject({ recipeName: 'Halal cart chicken and rice', cookedOn: null, rating: 'love' });
    expect((await updateCook(entry!.id, { notes: 'So good' })).after.dateNote).toMatch(/December 2026/);
    expect((await updateCook(entry!.id, { cookedOn: '2026-12-12' })).after).toMatchObject({ cookedOn: '2026-12-12', dateNote: '' });
    expect(await getCookStats(entry!.recipeId)).toMatchObject({ timesMade: 1, lastMade: '2026-12-12', lastMadeNote: null });
  });
  it('removes an entry from the log and counts, and puts it back', async () => {
    const recipeId = await makeRecipe();
    const { cook } = await logCook({ recipeId, rating: 'love' });
    await setCookArchived(cook.id, true);
    expect(await getCookLog()).toHaveLength(0);
    expect(await getCookStats(recipeId)).toEqual({ timesMade: 0, lastMade: null, lastMadeNote: null, lastRating: null });
    expect((await setCookArchived(cook.id, false)).after).toEqual(cook);
    expect((await getCookStats(recipeId)).timesMade).toBe(1);
  });
});

it('filters by rating and date', async () => {
  const [a, b] = [await makeRecipe('A'), await makeRecipe('B')];
  await logCook({ recipeId: a, cookedOn: '2026-01-05', rating: 'love' });
  await logCook({ recipeId: b, cookedOn: '2026-02-05', rating: 'ok' });
  const names = async (filter: object) => (await getCookLog(filter)).map((cook) => cook.recipeName);
  expect(await names({})).toEqual(['B', 'A']);
  expect(await names({ rating: 'love' })).toEqual(['A']);
  expect(await names({ from: '2026-02-01' })).toEqual(['B']);
  expect(await names({ to: '2026-01-05' })).toEqual(['A']);
  expect(await names({ limit: 1 })).toEqual(['B']);
});

it('shows the same numbers on a recipe and in search, and keeps history when archived', async () => {
  const recipeId = await makeRecipe();
  await makeRecipe('Never made');
  await logCook({ recipeId, cookedOn: '2026-01-05', rating: 'ok' });
  await logCook({ recipeId, cookedOn: '2026-02-05' });
  const expected = { timesMade: 2, lastMade: '2026-02-05', lastRating: 'ok' };
  expect(await getRecipe(recipeId)).toMatchObject(expected);
  expect(await searchRecipes()).toMatchObject([expected, { timesMade: 0, lastMade: null }]);
  await setRecipeArchived(recipeId, true);
  expect(await getCookLog({ recipeId })).toHaveLength(2);
});

it('describes the count in words', () => {
  const stats = { lastMade: null, lastMadeNote: null, lastRating: null };
  expect(describeCooks({ ...stats, timesMade: 0 })).toBe('Not made yet');
  expect(describeCooks({ ...stats, timesMade: 1, lastMade: '2026-12-05' })).toBe('Made once, on 5 December 2026');
  expect(describeCooks({ ...stats, timesMade: 2, lastMade: '2026-12-05' })).toBe('Made twice, last on 5 December 2026');
  expect(describeCooks({ ...stats, timesMade: 3 })).toBe('Made 3 times');
  expect(describeCooks({ ...stats, timesMade: 1, lastMadeNote: 'December 2026, day not recorded' })).toBe('Made once (December 2026, day not recorded)');
});
