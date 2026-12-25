import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '../src/db';
import { seed } from '../src/db/seed';
import { formatWeek, weekStart } from '../src/domain/dates';
import { placeInOrder } from '../src/domain/rotation';
import { logCook, setCookArchived } from '../src/services/cook-log';
import { addRecipe, setRecipeArchived, updateRecipe } from '../src/services/recipes';
import { getRotation, updateRotation, type Rotation } from '../src/services/rotation';
import { emptyDatabase } from './helpers';

/** Noon in New Zealand on that date. */
const goTo = (date: string) => vi.setSystemTime(new Date(`${date}T00:00:00Z`));
const short: Record<string, string> = { 'Halal cart chicken and rice': 'halal', 'Beef and lentil bolognese': 'bolognese', 'Chicken fried rice': 'fried rice', 'Chicken tinga bowls': 'tinga', 'Lo mein': 'lo mein' };
const dish = (name?: string) => (name ? short[name] ?? name : null);
const names = (rotation: Rotation) => rotation.weeks.map((week) => dish(week.recipe?.name) ?? week.status);
const upcoming = async (weeks: number) => names(await getRotation({ weeks }));
const ordered = async (...wanted: string[]) => {
  const { order } = await getRotation();
  return wanted.map((name) => { const slot = order.find((entry) => dish(entry.recipe.name) === name)!; return { slotId: slot.slotId, recipeId: slot.recipe.id, portions: slot.portions }; });
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  goTo('2026-12-30');
  await emptyDatabase();
  await seed(getDb());
});
afterEach(() => void vi.useRealTimers());

describe('weeks', () => {
  it('start on Monday, across a new year', () => {
    expect(['2026-12-28', '2026-12-30', '2027-01-03'].map(weekStart)).toEqual(['2026-12-28', '2026-12-28', '2026-12-28']);
    expect(formatWeek('2026-12-28')).toBe('28 December to 3 January');
  });
  it('repeat the order and hold back for skips', () => {
    const plan = { anchorWeek: '2026-12-28', anchorPlace: 1, length: 3, skippedWeeks: ['2027-01-04', '2026-01-05'] };
    const place = (week: string) => placeInOrder(week, plan);
    expect(['2026-12-21', '2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18'].map(place)).toEqual([null, 1, 2, 2, 0]);
  });
});

describe('this week and next', () => {
  it('follows the order and repeats', async () => {
    expect(await upcoming(7)).toEqual(['bolognese', 'fried rice', 'tinga', 'lo mein', 'halal', 'bolognese', 'fried rice']);
    goTo('2027-01-04');
    expect(await upcoming(2)).toEqual(['fried rice', 'tinga']);
  });
  it('changes week at midnight on Sunday in New Zealand', async () => {
    vi.setSystemTime(new Date('2027-01-03T10:59:00Z'));
    expect((await upcoming(1))[0]).toBe('bolognese');
    vi.setSystemTime(new Date('2027-01-03T11:01:00Z'));
    expect((await upcoming(1))[0]).toBe('fried rice');
  });
  it('knows when it has not started, and can start early', async () => {
    goTo('2026-12-25');
    const waiting = await getRotation();
    expect(names(waiting)).toEqual(['not_started', 'bolognese']);
    expect(waiting.startsOn).toBe('2026-12-28');
    const slots = await ordered('halal', 'bolognese', 'fried rice', 'tinga', 'lo mein');
    expect(names((await updateRotation({ action: 'set_order', slots })).after)).toEqual(['not_started', 'bolognese']);
    const { after } = await updateRotation({ action: 'set_order', slots, thisWeek: 2 });
    expect(names(after)).toEqual(['bolognese', 'fried rice']);
    expect(after.startsOn).toBeNull();
  });
  it('shows when the batch has been cooked', async () => {
    const recipeId = (await getRotation()).weeks[0]!.recipe!.id;
    await logCook({ recipeId, cookedOn: '2026-12-27' });
    expect((await getRotation()).weeks[0]!.cookedOn).toBeNull();
    const { cook } = await logCook({ recipeId, cookedOn: '2026-12-29' });
    expect((await getRotation({ weeks: 6 })).weeks.map((week) => week.cookedOn)).toEqual(['2026-12-29', null, null, null, null, null]);
    await setCookArchived(cook.id, true);
    expect((await getRotation()).weeks[0]!.cookedOn).toBeNull();
  });
  it('copes with an empty rotation', async () => {
    await emptyDatabase();
    expect(await getRotation()).toMatchObject({ order: [], startsOn: null, currentSlotId: null, weeks: [{ status: 'not_started' }, { status: 'not_started' }] });
    await expect(updateRotation({ action: 'skip', week: '2026-12-30' })).rejects.toMatchObject({ code: 'conflict' });
    const { id } = await addRecipe({ name: 'Soup', servings: 4 });
    expect(names((await updateRotation({ action: 'set_order', slots: [{ recipeId: id }] })).after)).toEqual(['Soup', 'Soup']);
  });
});

describe('skipping', () => {
  it('pushes the batch to the next week and can be undone', async () => {
    const { before, after } = await updateRotation({ action: 'skip', week: '2026-12-30' });
    expect(names(before)).toEqual(['bolognese', 'fried rice']);
    expect(names(after)).toEqual(['skipped', 'bolognese']);
    expect(await upcoming(4)).toEqual(['skipped', 'bolognese', 'fried rice', 'tinga']);
    goTo('2027-01-05');
    expect(await upcoming(2)).toEqual(['bolognese', 'fried rice']);
    goTo('2026-12-30');
    expect(names((await updateRotation({ action: 'restore', week: '2026-12-28' })).after)).toEqual(['bolognese', 'fried rice']);
  });
  it('shows the affected week when it is further ahead', async () => {
    expect(names((await updateRotation({ action: 'skip', week: '2027-01-14' })).after)).toEqual(['bolognese', 'fried rice', 'skipped', 'tinga']);
  });
  it.each([['2026-12-27', 'invalid', /passed/], ['2028-06-01', 'invalid', /within the next year/], ['soon', 'invalid', /real date/]])('refuses %s', async (week, code, message) => {
    await expect(updateRotation({ action: 'skip', week })).rejects.toMatchObject({ code, message: expect.stringMatching(message) });
  });
  it('refuses a week before the start', async () => {
    goTo('2026-12-25');
    await expect(updateRotation({ action: 'skip', week: '2026-12-25' })).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/starts on 28 December 2026/) });
  });
});

describe('swapping', () => {
  it('changes one week only', async () => {
    const { id } = await addRecipe({ name: 'Soup', servings: 4 });
    const { after } = await updateRotation({ action: 'swap', week: '2026-12-28', recipeId: id });
    expect(after.weeks[0]).toMatchObject({ status: 'swapped', recipe: { name: 'Soup' }, usual: { name: 'Beef and lentil bolognese' } });
    expect(await upcoming(3)).toEqual(['Soup', 'fried rice', 'tinga']);
    await updateRotation({ action: 'restore', week: '2026-12-28' });
    expect(await upcoming(1)).toEqual(['bolognese']);
  });
  it('trades two weeks, and trading again undoes it', async () => {
    await updateRotation({ action: 'swap_with_next_week', week: '2026-12-28' });
    expect(await upcoming(3)).toEqual(['fried rice', 'bolognese', 'tinga']);
    const { after } = await updateRotation({ action: 'swap_with_next_week', week: '2026-12-28' });
    expect(after.weeks.map((week) => week.status)).toEqual(['planned', 'planned']);
    await updateRotation({ action: 'skip', week: '2027-01-04' });
    await expect(updateRotation({ action: 'swap_with_next_week', week: '2026-12-28' })).rejects.toMatchObject({ code: 'conflict' });
  });
  it('undoes both halves of a trade, from either week, but not a separate swap', async () => {
    for (const week of ['2026-12-28', '2027-01-04']) {
      await updateRotation({ action: 'swap_with_next_week', week: '2026-12-28' });
      await updateRotation({ action: 'restore', week });
      expect(await upcoming(3)).toEqual(['bolognese', 'fried rice', 'tinga']);
    }
    const [tinga] = await ordered('tinga');
    await updateRotation({ action: 'swap', week: '2026-12-28', recipeId: tinga!.recipeId });
    await updateRotation({ action: 'swap', week: '2027-01-04', recipeId: tinga!.recipeId });
    await updateRotation({ action: 'restore', week: '2026-12-28' });
    expect(await upcoming(2)).toEqual(['bolognese', 'tinga']);
  });
  it('refuses drafts, archived and unknown recipes', async () => {
    const draft = await addRecipe({ name: 'Draft', servings: 4, status: 'draft' });
    const old = await addRecipe({ name: 'Old', servings: 4 });
    await setRecipeArchived(old.id, true);
    const swap = (recipeId: string) => updateRotation({ action: 'swap', week: '2026-12-28', recipeId });
    await expect(swap(draft.id)).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/draft/) });
    await expect(swap(old.id)).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/archived/) });
    await expect(swap('00000000-0000-4000-8000-000000000000')).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('changing the order', () => {
  it('keeps this week and changes what follows', async () => {
    goTo('2027-01-06'); // fried rice week
    const { after } = await updateRotation({ action: 'set_order', slots: await ordered('lo mein', 'fried rice', 'halal', 'bolognese', 'tinga') });
    expect(names(after)).toEqual(['fried rice', 'halal']);
    expect(await upcoming(6)).toEqual(['fried rice', 'halal', 'bolognese', 'tinga', 'lo mein', 'fried rice']);
  });
  it('keeps a skip and a swap in place', async () => {
    await updateRotation({ action: 'skip', week: '2026-12-28' });
    await updateRotation({ action: 'set_order', slots: await ordered('tinga', 'bolognese', 'lo mein', 'halal', 'fried rice') });
    expect(await upcoming(3)).toEqual(['skipped', 'bolognese', 'lo mein']);
  });
  it('adds, removes and sets portions', async () => {
    const { id } = await addRecipe({ name: 'Soup', servings: 4 });
    const [bolognese, tinga] = await ordered('bolognese', 'tinga');
    const { after } = await updateRotation({ action: 'set_order', slots: [{ ...bolognese!, portions: 6 }, { recipeId: id }, tinga!] });
    expect(names(after)).toEqual(['bolognese', 'Soup']);
    expect(after.weeks.map((week) => week.portions)).toEqual([6, 4]);
    expect(after.order).toHaveLength(3);
  });
  it('will not remove the current batch unless you pick another', async () => {
    const slots = await ordered('halal', 'fried rice');
    await expect(updateRotation({ action: 'set_order', slots })).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/bolognese is the current batch/) });
    expect((await getRotation()).order).toHaveLength(5);
    expect(names((await updateRotation({ action: 'set_order', slots, thisWeek: 2 })).after)).toEqual(['fried rice', 'halal']);
  });
  it('refuses stale, repeated or empty lists', async () => {
    const [slot] = await ordered('bolognese');
    const set = (slots: object[], extra = {}) => updateRotation({ action: 'set_order', slots, ...extra } as never);
    await expect(set([slot!, { ...slot!, slotId: '00000000-0000-4000-8000-000000000000' }])).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/changed since/) });
    await expect(set([slot!, slot!])).rejects.toMatchObject({ code: 'invalid' });
    await expect(set([])).rejects.toMatchObject({ code: 'invalid', message: expect.stringMatching(/at least one/) });
    await expect(set([slot!], { thisWeek: 2 })).rejects.toMatchObject({ code: 'invalid' });
  });
  it('does not lose a change when two arrive together', async () => {
    await Promise.all([updateRotation({ action: 'skip', week: '2026-12-28' }), updateRotation({ action: 'skip', week: '2027-01-04' })]);
    expect(await upcoming(3)).toEqual(['skipped', 'skipped', 'bolognese']);
  });
});

it('keeps planned recipes from being archived or turned into drafts', async () => {
  const { order } = await getRotation();
  const planned = order[0]!.recipe.id;
  await expect(setRecipeArchived(planned, true)).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/in your rotation/) });
  await expect(updateRecipe(planned, { status: 'draft' })).rejects.toMatchObject({ code: 'conflict' });
  await updateRecipe(planned, { tweaks: 'Fine' });
  const { id } = await addRecipe({ name: 'Soup', servings: 4 });
  await updateRotation({ action: 'swap', week: '2027-01-04', recipeId: id });
  await expect(setRecipeArchived(id, true)).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/4 January 2027/) });
  goTo('2027-01-12');
  expect((await setRecipeArchived(id, true)).after.archivedAt).not.toBeNull();
});
