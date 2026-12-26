import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../src/db';
import { seed } from '../src/db/seed';
import { addDays, todayInNz } from '../src/domain/dates';
import { addLeftovers } from '../src/services/batches';
import { logCook } from '../src/services/cook-log';
import { addRecipe, setRecipeArchived, updateRecipe } from '../src/services/recipes';
import { getRotation, updateRotation, type Rotation } from '../src/services/rotation';
import { emptyDatabase } from './helpers';

const short: Record<string, string> = { 'Halal cart chicken and rice': 'halal', 'Beef and lentil bolognese': 'bolognese', 'Chicken fried rice': 'fried rice', 'Chicken tinga bowls': 'tinga', 'Lo mein': 'lo mein' };
const dish = (name: string) => short[name] ?? name;
const names = ({ order }: Rotation) => order.map(({ recipe }) => dish(recipe.name));
const order = async () => names(await getRotation());
const slot = async (name: string) => (await getRotation()).order.find(({ recipe }) => dish(recipe.name) === name)!;
const ordered = (...wanted: string[]) => Promise.all(wanted.map(async (name) => { const { slotId, recipe, portions } = await slot(name); return { slotId, recipeId: recipe.id, portions }; }));
const cook = async (name: string, cookedOn?: string) => logCook({ recipeId: (await slot(name)).recipe.id, cookedOn });

beforeEach(async () => { await emptyDatabase(); await seed(getDb()); });

describe('the order to cook in', () => {
  it('starts after the dish already cooked', async () => expect(await order()).toEqual(['bolognese', 'fried rice', 'tinga', 'lo mein', 'halal']));
  it('moves a cooked recipe to the back, wherever it was', async () => {
    await cook('bolognese');
    expect(await order()).toEqual(['fried rice', 'tinga', 'lo mein', 'halal', 'bolognese']);
    await cook('lo mein');
    expect(await order()).toEqual(['fried rice', 'tinga', 'halal', 'bolognese', 'lo mein']);
  });
  it('does not move for the same cook twice, an older cook filled in later, leftovers, or a recipe outside it', async () => {
    const today = todayInNz();
    await cook('bolognese', addDays(today, -1));
    await cook('fried rice');
    const after = ['tinga', 'lo mein', 'halal', 'bolognese', 'fried rice'];
    expect(await order()).toEqual(after);
    await cook('bolognese', addDays(today, -1));
    await cook('bolognese', addDays(today, -30));
    await addLeftovers({ recipeId: (await slot('tinga')).recipe.id, portionsLeft: 2 });
    await logCook({ recipeId: (await addRecipe({ name: 'Soup', servings: 4 })).id });
    expect(await order()).toEqual(after);
  });
  it('skips one place to the back, and a second tap does not skip the next', async () => {
    const { slotId } = await slot('bolognese');
    const { before, after } = await updateRotation({ action: 'skip', slotId });
    expect([names(before)[0], names(after)]).toEqual(['bolognese', ['fried rice', 'tinga', 'lo mein', 'halal', 'bolognese']]);
    expect(names((await updateRotation({ action: 'skip', slotId })).after)[0]).toBe('fried rice');
    await expect(updateRotation({ action: 'skip', slotId: '00000000-0000-4000-8000-000000000000' })).rejects.toMatchObject({ code: 'conflict' });
  });
});

describe('changing the order', () => {
  it('reorders, adds, removes and sets portions', async () => {
    const { id } = await addRecipe({ name: 'Soup', servings: 4 });
    const [bolognese, tinga] = await ordered('bolognese', 'tinga');
    const { after } = await updateRotation({ action: 'set_order', slots: [tinga!, { recipeId: id }, { ...bolognese!, portions: 6 }] });
    expect(after.order.map(({ recipe, portions }) => [dish(recipe.name), portions])).toEqual([['tinga', 4], ['Soup', 4], ['bolognese', 6]]);
  });
  it('refuses stale, repeated or empty lists', async () => {
    const [first] = await ordered('bolognese');
    const set = (slots: object[]) => updateRotation({ action: 'set_order', slots } as never);
    await expect(set([first!, { ...first!, slotId: '00000000-0000-4000-8000-000000000000' }])).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/changed since/) });
    await expect(set([first!, first!])).rejects.toMatchObject({ code: 'invalid' });
    await expect(set([])).rejects.toMatchObject({ code: 'invalid', message: expect.stringMatching(/at least one/) });
  });
  it('refuses drafts, archived and unknown recipes', async () => {
    const draft = await addRecipe({ name: 'Draft', servings: 4, status: 'draft' });
    const old = await addRecipe({ name: 'Old', servings: 4 });
    await setRecipeArchived(old.id, true);
    const add = (recipeId: string) => updateRotation({ action: 'set_order', slots: [{ recipeId }] });
    await expect(add(draft.id)).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/draft/) });
    await expect(add(old.id)).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/archived/) });
    await expect(add('00000000-0000-4000-8000-000000000000')).rejects.toMatchObject({ code: 'not_found' });
  });
  it('does not lose a change when two arrive together', async () => {
    const [a, b] = await ordered('bolognese', 'fried rice');
    await Promise.all([a!, b!].map(({ slotId }) => updateRotation({ action: 'skip', slotId })));
    expect((await order()).slice(0, 3)).toEqual(['tinga', 'lo mein', 'halal']);
  });
});

it('keeps recipes in the rotation from being archived or turned into drafts', async () => {
  const { recipe: { id } } = await slot('tinga');
  await expect(setRecipeArchived(id, true)).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/in your rotation/) });
  await expect(updateRecipe(id, { status: 'draft' })).rejects.toMatchObject({ code: 'conflict' });
  await updateRecipe(id, { tweaks: 'Fine' });
});
