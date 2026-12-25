import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../src/db';
import { cookLogs, ingredients, rotationSlots, rotationState } from '../src/db/schema';
import { seed } from '../src/db/seed';
import { addRecipe, getRecipe, listIngredients, searchRecipes, setRecipeArchived, updateRecipe } from '../src/services/recipes';
import { emptyDatabase } from './helpers';

beforeEach(emptyDatabase);

const curry = {
  name: 'Test curry', servings: 8, tags: ['Freezer', 'freezer', 'chicken'], proteinPerPortion: 32,
  ingredients: [
    { name: 'chicken thighs', quantity: 2, unit: 'lb' as const, aisle: 'meat_fish' as const, originalText: '2 pounds chicken thighs' },
    { name: 'cilantro', quantity: 1, unit: 'bunch' as const, aisle: 'fruit_veg' as const },
    { name: 'salt', pantryStaple: true },
  ],
  steps: ['Brown the chicken.', 'Simmer.'],
};

describe('adding a recipe', () => {
  it('stores metric amounts and NZ names, and keeps the original wording', async () => {
    const recipe = await addRecipe(curry);
    expect(recipe.tags).toEqual(['freezer', 'chicken']);
    expect(recipe.steps).toEqual(curry.steps);
    expect(recipe.ingredients.map((line) => [line.name, line.quantity, line.unit])).toEqual([['Chicken thighs', 907.2, 'g'], ['Coriander', 1, 'bunch'], ['Salt', null, null]]);
    expect(recipe.ingredients[0]!.originalText).toBe('2 pounds chicken thighs');
    expect(recipe.ingredients[2]!.pantryStaple).toBe(true);
  });
  it('shares one ingredient between recipes, so its aisle is set once', async () => {
    const first = await addRecipe(curry);
    await addRecipe({ name: 'Salsa', servings: 4, ingredients: [{ name: 'Coriander', aisle: 'herbs_spices' }, { name: 'fresh Salt' }] });
    expect((await getRecipe(first.id)).ingredients[1]!.aisle).toBe('herbs_spices');
    expect((await listIngredients()).filter((item) => item.name === 'Coriander')).toHaveLength(1);
  });
  it('keeps the known aisle when none is given', async () => {
    await addRecipe(curry);
    const again = await addRecipe({ name: 'Again', servings: 4, ingredients: [{ name: 'Chicken thigh' }, { name: 'salt' }] });
    expect(again.ingredients.map((line) => [line.aisle, line.pantryStaple])).toEqual([['meat_fish', false], ['other', true]]);
  });
  it('uses your own alternative names', async () => {
    const recipe = await addRecipe({ name: 'A', servings: 4, ingredients: [{ name: 'Coriander' }] });
    await getDb().update(ingredients).set({ aliases: ['dhania'] }).where(eq(ingredients.id, recipe.ingredients[0]!.ingredientId));
    expect((await addRecipe({ name: 'B', servings: 4, ingredients: [{ name: 'Dhania' }] })).ingredients[0]!.name).toBe('Coriander');
  });
  it('allows the same ingredient on two lines', async () => {
    const recipe = await addRecipe({ name: 'A', servings: 4, ingredients: [{ name: 'Onion', quantity: 1 }, { name: 'onions', quantity: 2, note: 'to serve' }] });
    expect(new Set(recipe.ingredients.map((line) => line.ingredientId)).size).toBe(1);
  });
  it('gives each new dish a colour not yet used', async () => {
    const [a, b] = [await addRecipe({ name: 'A', servings: 4 }), await addRecipe({ name: 'B', servings: 4 })];
    expect(a.colour).not.toBe(b.colour);
  });
  it.each([
    [{ servings: 4 }, /name/], [{ name: 'A', servings: 0 }, /servings/], [{ name: 'A', servings: 4, sourceUrl: 'javascript:alert(1)' }, /web address/],
    [{ name: 'A', servings: 4, ingredients: [{ name: 'Rice' }, { name: 'Oil', quantity: -1 }] }, /ingredients 2 quantity/], [{ name: 'A', servings: 4, nope: 1 }, /nope/],
  ])('explains what is wrong with %j', async (input, message) => {
    await expect(addRecipe(input as never)).rejects.toMatchObject({ code: 'invalid', message: expect.stringMatching(message) });
  });
});

describe('changing a recipe', () => {
  it('returns before and after, and leaves other fields alone', async () => {
    const recipe = await addRecipe(curry);
    const { before, after } = await updateRecipe(recipe.id, { tweaks: 'More chilli' });
    expect(before).toEqual(recipe);
    expect(after).toEqual({ ...recipe, tweaks: 'More chilli', updatedAt: after.updatedAt });
  });
  it('replaces a whole list when given one', async () => {
    const recipe = await addRecipe(curry);
    const { after } = await updateRecipe(recipe.id, { ingredients: [{ name: 'Tofu', quantity: 300, unit: 'g' }], steps: [] });
    expect(after.ingredients.map((line) => line.name)).toEqual(['Tofu']);
    expect(after.steps).toEqual([]);
  });
  it('changes nothing when part of it fails', async () => {
    const recipe = await addRecipe(curry);
    await expect(updateRecipe(recipe.id, { name: 'New', steps: ['ok', ''] })).rejects.toMatchObject({ code: 'invalid' });
    expect(await getRecipe(recipe.id)).toEqual(recipe);
  });
  it('says when a recipe does not exist', async () => {
    for (const id of ['nope', '00000000-0000-4000-8000-000000000000']) {
      await expect(getRecipe(id)).rejects.toMatchObject({ code: 'not_found' });
      await expect(updateRecipe(id, { name: 'x' })).rejects.toMatchObject({ code: 'not_found' });
    }
  });
  it('archives and restores without losing anything', async () => {
    const recipe = await addRecipe(curry);
    const { before, after } = await setRecipeArchived(recipe.id, true);
    expect([before.archivedAt, after.archivedAt]).toEqual([null, expect.any(Date)]);
    expect(await searchRecipes()).toHaveLength(0);
    expect(await searchRecipes({ archived: true })).toHaveLength(1);
    await setRecipeArchived(recipe.id, false);
    expect((await getRecipe(recipe.id)).ingredients).toHaveLength(3);
    expect(await searchRecipes()).toHaveLength(1);
  });
});

it('searches names, tags and ingredients, and treats % as text', async () => {
  await addRecipe(curry);
  await addRecipe({ name: 'Lo mein', servings: 3 });
  const names = async (query: string) => (await searchRecipes({ query })).map((recipe) => recipe.name);
  expect(await names('CURRY')).toEqual(['Test curry']);
  expect(await names('freez')).toEqual(['Test curry']);
  expect(await names('coriander')).toEqual(['Test curry']);
  expect(await names('cilantro')).toEqual(['Test curry']);
  expect(await names('%')).toEqual([]);
  expect((await searchRecipes({ tag: 'chicken' }))[0]!.ingredientCount).toBe(3);
});

it('seeds names and links once, without inventing ingredients', async () => {
  const db = getDb();
  expect(await seed(db)).toBe(true);
  expect(await seed(db)).toBe(false);
  const all = await searchRecipes();
  expect(all).toHaveLength(5);
  expect(all.every((recipe) => recipe.ingredientCount === 0 && recipe.sourceUrl && recipe.proteinPerPortion === null)).toBe(true);
  const slots = await db.select().from(rotationSlots).orderBy(rotationSlots.position);
  const named = slots.map((slot) => all.find((recipe) => recipe.id === slot.recipeId)!.name);
  expect(named).toEqual(['Halal cart chicken and rice', 'Beef and lentil bolognese', 'Chicken fried rice', 'Chicken tinga bowls', 'Lo mein']);
  expect((await db.select().from(rotationState))[0]).toMatchObject({ anchorWeek: '2026-12-28', anchorSlotId: slots[1]!.id });
  expect(await db.select().from(cookLogs)).toMatchObject([{ recipeId: slots[0]!.recipeId, rating: 'love', cookedOn: null }]);
});
