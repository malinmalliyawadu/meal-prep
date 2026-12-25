import { beforeEach, describe, expect, it } from 'vitest';
import type { Unit } from '../src/domain/constants';
import { formatToBuy, groupItems, listAsText, mergeBatches } from '../src/domain/shopping';
import { addRecipe, setRecipeArchived, updateRecipe } from '../src/services/recipes';
import { createShoppingList, getShoppingList, listShoppingLists, updateShoppingList } from '../src/services/shopping';
import { emptyDatabase } from './helpers';

describe('merging', () => {
  const line = (ingredientId: string, quantity: number | null, unit: Unit | null, extra = {}) => ({ ingredientId, name: ingredientId, quantity, unit, aisle: 'pantry' as const, pantryStaple: false, ...extra });
  const merge = (...lines: ReturnType<typeof line>[]) => mergeBatches([{ servings: 4, portions: 4, ingredients: lines }]).map(({ name, quantity, unit }) => [name, quantity, unit]);

  it('scales each batch before adding', () => {
    expect(mergeBatches([
      { servings: 8, portions: 4, ingredients: [line('chicken', 900, 'g')] },
      { servings: 3, portions: 6, ingredients: [line('chicken', 300, 'g')] },
    ])).toEqual([{ name: 'chicken', quantity: 1050, unit: 'g', aisle: 'pantry', checkAtHome: false }]);
  });
  it('combines spoons and millilitres exactly', () => {
    expect(merge(line('oil', 2, 'tbsp'), line('oil', 3, 'tsp'))).toEqual([['oil', 3, 'tbsp']]);
    expect(merge(line('oil', 2, 'tbsp'), line('oil', 3, 'tsp'), line('oil', 60, 'ml'))).toEqual([['oil', 105, 'ml']]);
    expect(merge(line('oil', 1, 'tsp'), line('oil', 1, 'tsp'))).toEqual([['oil', 2, 'tsp']]);
  });
  it('never guesses between weight, volume and count', () => {
    expect(merge(line('stock', 100, 'g'), line('stock', 200, 'ml'), line('stock', 1, null), line('stock', 1, 'can'))).toHaveLength(4);
  });
  it('folds "to taste" into a real amount, or keeps it with none', () => {
    expect(merge(line('salt', null, null), line('salt', 1, 'tsp'))).toEqual([['salt', 1, 'tsp']]);
    expect(merge(line('salt', null, null), line('salt', null, null))).toEqual([['salt', null, null]]);
  });
  it.each([[1.5, null, '2'], [0.3, 'bunch', '1 bunch'], [2.02, 'can', '2 cans'], [1.5, 'tsp', '1½ tsp'], [453.6, 'g', '455 g'], [null, null, '']] as const)('shows %s %s to buy as "%s"', (quantity, unit, text) => {
    expect(formatToBuy({ quantity, unit })).toBe(text);
  });
});

describe('shopping lists', () => {
  beforeEach(emptyDatabase);
  const curry = () => addRecipe({ name: 'Curry', servings: 8, ingredients: [
    { name: 'Chicken thighs', quantity: 1, unit: 'kg', aisle: 'meat_fish' }, { name: 'Onion', quantity: 3, aisle: 'fruit_veg' }, { name: 'Salt', aisle: 'herbs_spices', pantryStaple: true }] });
  const stirFry = () => addRecipe({ name: 'Stir fry', servings: 4, ingredients: [
    { name: 'chicken thigh', quantity: 400, unit: 'g' }, { name: 'onions', quantity: 1 }, { name: 'Oil', quantity: 2, unit: 'tbsp', aisle: 'pantry', pantryStaple: true }] });
  const make = async () => {
    const [a, b] = [await curry(), await stirFry()];
    return createShoppingList({ batches: [{ recipeId: a.id, portions: 4 }, { recipeId: b.id }] });
  };
  const nobody = '00000000-0000-4000-8000-000000000000';

  it('merges batches, groups by aisle and sets staples apart', async () => {
    const list = await make();
    expect(list.name).toBe('Curry, Stir fry');
    expect(list.batches.map((batch) => [batch.name, batch.portions])).toEqual([['Curry', 4], ['Stir fry', 4]]);
    expect(groupItems(list.items).map((group) => [group.label, group.items.map((item) => `${formatToBuy(item)} ${item.name}`.trim())])).toEqual([
      ['Fruit and veg', ['3 Onion']], ['Meat and fish', ['900 g Chicken thighs']], ['Check at home', ['2 tbsp Oil', 'Salt']],
    ]);
  });
  it('writes what is left as plain text', async () => {
    const list = await make();
    const { after } = await updateShoppingList(list.id, { tick: [list.items.find((item) => item.name === 'Onion')!.id] });
    expect(listAsText(after.name, after.items)).toBe('Curry, Stir fry\n\nMeat and fish:\n- 900 g Chicken thighs\n\nCheck at home:\n- 2 tbsp Oil\n- Salt');
    const all = await updateShoppingList(list.id, { tick: list.items.map((item) => item.id) });
    expect(listAsText('Shop', all.after.items)).toBe('Shop\n\nEverything is ticked.');
  });
  it('does not change when a recipe is edited', async () => {
    const recipe = await curry();
    const list = await createShoppingList({ name: 'Sunday', batches: [{ recipeId: recipe.id }] });
    await updateRecipe(recipe.id, { ingredients: [] });
    expect(await getShoppingList(list.id)).toEqual(list);
  });
  it('explains recipes it cannot shop for', async () => {
    const empty = await addRecipe({ name: 'Lo mein', servings: 4 });
    const draft = await addRecipe({ name: 'Draft', servings: 4, status: 'draft' });
    const old = await curry();
    await setRecipeArchived(old.id, true);
    const create = (recipeId: string) => createShoppingList({ batches: [{ recipeId }] });
    await expect(create(empty.id)).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/Lo mein has no ingredients/) });
    await expect(create(draft.id)).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/draft/) });
    await expect(create(old.id)).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/archived/) });
    await expect(create(nobody)).rejects.toMatchObject({ code: 'not_found' });
    await expect(createShoppingList({ batches: [] })).rejects.toMatchObject({ code: 'invalid' });
    expect(await listShoppingLists()).toHaveLength(0);
  });
  it('ticks, unticks and returns before and after', async () => {
    const list = await make();
    const id = list.items[0]!.id;
    const { before, after } = await updateShoppingList(list.id, { tick: [id] });
    expect([before.items[0]!.ticked, after.items[0]!.ticked]).toEqual([false, true]);
    expect((await listShoppingLists())[0]).toMatchObject({ total: 4, ticked: 1 });
    await updateShoppingList(list.id, { tick: [id] });
    expect((await updateShoppingList(list.id, { untick: [id] })).after.items).toEqual(list.items);
  });
  it('adds by hand using the aisle it knows, and NZ names', async () => {
    const list = await make();
    const { after } = await updateShoppingList(list.id, { add: [{ name: 'onions' }, { name: 'cilantro', quantity: 1, unit: 'bunch' }, { name: 'Dishwashing liquid' }, { name: 'Rice', quantity: 2, unit: 'kg', aisle: 'pantry' }] });
    expect(after.items.filter((item) => item.addedByHand).map((item) => [item.name, item.aisle, item.quantity, item.unit])).toEqual([
      ['Onions', 'fruit_veg', null, null], ['Coriander', 'other', 1, 'bunch'], ['Dishwashing liquid', 'other', null, null], ['Rice', 'pantry', 2000, 'g']]);
  });
  it('removes, restores and moves staples you have run out of', async () => {
    const list = await make();
    const salt = list.items.find((item) => item.name === 'Salt')!;
    expect((await updateShoppingList(list.id, { remove: [salt.id] })).after.items).toHaveLength(3);
    expect((await listShoppingLists())[0]!.total).toBe(3);
    expect((await updateShoppingList(list.id, { restore: [salt.id] })).after.items).toEqual(list.items);
    expect((await updateShoppingList(list.id, { need: [salt.id] })).after.items.find((item) => item.id === salt.id)!.checkAtHome).toBe(false);
  });
  it('opens the newest list in use, and archives', async () => {
    await expect(getShoppingList()).rejects.toMatchObject({ code: 'not_found', message: expect.stringMatching(/no shopping list yet/) });
    const first = await make();
    const second = await createShoppingList({ name: 'Second', batches: [{ recipeId: first.batches[0]!.recipeId }] });
    expect((await getShoppingList()).id).toBe(second.id);
    await updateShoppingList(second.id, { archived: true });
    expect((await getShoppingList()).id).toBe(first.id);
    expect((await listShoppingLists({ archived: true })).map((list) => list.name)).toEqual(['Second']);
    expect((await updateShoppingList(second.id, { archived: false, name: 'Back' })).after).toMatchObject({ name: 'Back', archivedAt: null });
  });
  it('refuses unclear or unknown changes', async () => {
    const list = await make();
    const id = list.items[0]!.id;
    await expect(updateShoppingList(list.id, {})).rejects.toMatchObject({ code: 'invalid', message: 'Say what to change' });
    await expect(updateShoppingList(list.id, { tick: [id], untick: [id] })).rejects.toMatchObject({ code: 'invalid' });
    await expect(updateShoppingList(list.id, { tick: [id, nobody] })).rejects.toMatchObject({ code: 'not_found', message: expect.stringMatching(nobody) });
    expect((await getShoppingList(list.id)).items[0]!.ticked).toBe(false);
    for (const bad of [nobody, 'nope']) await expect(updateShoppingList(bad, { name: 'x' })).rejects.toMatchObject({ code: 'not_found' });
    const other = await createShoppingList({ batches: [{ recipeId: list.batches[0]!.recipeId }] });
    await expect(updateShoppingList(other.id, { tick: [id] })).rejects.toMatchObject({ code: 'not_found' });
  });
});
