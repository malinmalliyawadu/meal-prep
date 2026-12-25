import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import type { FoodPack, PackedFood } from '../src/domain/food-files';
import { importFoodData } from '../src/services/foods';
import { getIngredientMatch, getRecipeAmounts, listIngredientMatches, setIngredientMatch, setIngredientWeight, setLineSettings } from '../src/services/ingredient-foods';
import { addRecipe, updateRecipe } from '../src/services/recipes';
import { emptyDatabase } from './helpers';

// Made-up foods and weights.
const food = (id: string, name: string, measures: [string, string][] = [], ediblePercent = '100'): PackedFood => ({ id, name, otherNames: '', group: 'Vegetables and pulses', ediblePercent, values: [], measures: measures.map(([label, grams]) => ({ label, grams, density: null })) });
const pack: FoodPack = { format: 1, sources: [
  { source: 'nzfcd', release: 'one', retention: [], foods: [
    food('X1', 'Onion, brown, fresh, raw', [['1 onion', '100']], '90'), food('X2', 'Tomato, red, medium, raw', [['1 fruit', '120']]), food('X3', 'Tomato, in tomato juice, plain, canned, undrained, salt added'), food('X4', 'Leek, raw', [], '50'),
  ] },
  { source: 'usda_sr', release: 'one', retention: [], foods: [food('U1', 'Onions, raw', [['1 small', '60']])] },
] };
const ingredients = [
  { name: 'Onion', quantity: 2 }, { name: 'Tomatoes', quantity: 1, unit: 'can' as const, note: '400 g' }, { name: 'Tomatoes', quantity: 2 },
  { name: 'Leek', quantity: 200, unit: 'g' as const, note: 'optional' }, { name: 'Water', quantity: 500, unit: 'ml' as const }, { name: 'Gochujang', quantity: 1, unit: 'tbsp' as const },
];
let recipeId: string;
const lines = async () => (await getRecipeAmounts(recipeId)).lines;
const named = async (name: string, canned = false) => (await lines()).find((line) => line.name === name && line.canned === canned)!;

beforeEach(async () => {
  await emptyDatabase();
  await importFoodData(gzipSync(JSON.stringify(pack)));
  recipeId = (await addRecipe({ name: 'Test', servings: 4, ingredients })).id;
});
const confirm = async (name: string, canned = false) => {
  const { ingredientId, match } = await named(name, canned);
  return setIngredientMatch({ ingredientId, canned, foodId: match.food!.id, usdaFoodId: match.usdaFood?.id ?? null });
};

describe('matching', () => {
  it('suggests foods but counts none until you confirm', async () => {
    const found = await lines();
    expect(found.map((line) => [line.name, line.match.status, line.match.food?.sourceFoodId, line.counted])).toEqual([
      ['Onion', 'suggested', 'X1', false], ['Tomatoes', 'suggested', 'X3', false], ['Tomatoes', 'suggested', 'X2', false], ['Leek', 'suggested', 'X4', false], ['Water', 'left_out', undefined, false], ['Gochujang', 'none', undefined, false],
    ]);
    expect(found[0]!.weight).toMatchObject({ grams: 200, guess: false });
  });
  it('remembers a choice for every recipe, and shows before and after', async () => {
    const { before, after } = await confirm('Onion');
    expect([before.status, after.status, after.food?.sourceFoodId, after.usdaFood?.sourceFoodId]).toEqual(['suggested', 'confirmed', 'X1', 'U1']);
    const other = await addRecipe({ name: 'Other', servings: 2, ingredients: [{ name: 'onions', quantity: 1, note: 'small' }] });
    expect((await getRecipeAmounts(other.id)).lines[0]).toMatchObject({ counted: true, weight: { grams: 60 } });
  });
  it('keeps canned and fresh apart', async () => {
    await confirm('Tomatoes', true);
    expect([(await named('Tomatoes', true)).counted, (await named('Tomatoes')).counted]).toEqual([true, false]);
    expect((await named('Tomatoes', true)).weight).toMatchObject({ grams: 400, guess: false });
    expect((await listIngredientMatches()).filter((row) => row.name === 'Tomatoes').map((row) => [row.canned, row.match.status])).toEqual([[false, 'suggested'], [true, 'confirmed']]);
  });
  it('can leave an ingredient out, and change back', async () => {
    const { ingredientId, match } = await named('Onion');
    expect((await setIngredientMatch({ ingredientId, foodId: null })).after.status).toBe('left_out');
    expect((await setIngredientMatch({ ingredientId, foodId: match.food!.id })).after).toMatchObject({ status: 'confirmed', weighedAs: 'bought' });
  });
  it('keeps matches when newer food data is loaded', async () => {
    await confirm('Onion');
    await importFoodData(gzipSync(JSON.stringify({ ...pack, sources: [{ ...pack.sources[0]!, foods: pack.sources[0]!.foods.slice(1) }] })));
    expect((await named('Onion')).match).toMatchObject({ status: 'confirmed', food: { sourceFoodId: 'X1' } });
  });
  it('refuses a USDA food as the main food, and things that do not exist', async () => {
    const { ingredientId, match } = await named('Onion');
    await expect(setIngredientMatch({ ingredientId, foodId: match.usdaFood!.id })).rejects.toThrow('New Zealand database');
    await expect(setIngredientMatch({ ingredientId, foodId: match.food!.id, usdaFoodId: match.food!.id })).rejects.toThrow('USDA');
    await expect(setIngredientMatch({ ingredientId, foodId: recipeId })).rejects.toThrow('does not exist');
    await expect(setIngredientMatch({ ingredientId: recipeId, foodId: null })).rejects.toThrow('does not exist');
    expect((await named('Onion')).match.status).toBe('suggested');
  });
  it('lists every use of an ingredient with its weight', async () => {
    const { ingredientId } = await named('Onion');
    expect(await getIngredientMatch({ ingredientId })).toMatchObject({ name: 'Onion', suggestions: [{ food: { sourceFoodId: 'X1' }, confidence: 'high' }], uses: [{ recipeName: 'Test', weight: { grams: 200 } }] });
  });
});

it('uses your own weight, and goes back when you clear it', async () => {
  const { ingredientId } = await confirm('Onion').then(() => named('Onion'));
  await setIngredientWeight({ ingredientId, unit: 'each', grams: 80, guess: true });
  expect((await named('Onion')).weight).toMatchObject({ grams: 160, guess: true });
  expect(await setIngredientWeight({ ingredientId, unit: 'each', grams: null })).toEqual({ before: [{ unit: 'each', grams: 80, guess: true }], after: [] });
  expect((await named('Onion')).weight).toMatchObject({ grams: 200, guess: false });
  await expect(setIngredientWeight({ ingredientId, unit: 'each', grams: 0 })).rejects.toThrow('above zero');
});

describe('what counts', () => {
  it('leaves optional ingredients out until switched on', async () => {
    await confirm('Leek');
    const leek = await named('Leek');
    expect(leek).toMatchObject({ optional: true, counted: false, eatenGrams: null });
    await setLineSettings(recipeId, leek.id, { includeOptional: true });
    expect(await named('Leek')).toMatchObject({ counted: true, eatenGrams: 100 }); // 200 g bought, half of it edible
  });
  it('counts only the share that is eaten', async () => {
    const { id } = await confirm('Onion').then(() => named('Onion'));
    expect(await setLineSettings(recipeId, id, { shareEaten: 25 })).toMatchObject({ before: { shareEaten: 100 }, after: { shareEaten: 25 } });
    expect((await named('Onion')).eatenGrams).toBe(50);
    await expect(setLineSettings(recipeId, id, { shareEaten: 101 })).rejects.toThrow('0 to 100');
  });
  it('keeps the settings when the recipe is saved again, even in another order', async () => {
    const before = await named('Onion');
    await setLineSettings(recipeId, before.id, { shareEaten: 25 });
    await setLineSettings(recipeId, (await named('Leek')).id, { includeOptional: true });
    await updateRecipe(recipeId, { ingredients: [...ingredients].reverse() });
    expect(await named('Onion')).toMatchObject({ id: before.id, shareEaten: 25 });
    expect(await named('Leek')).toMatchObject({ optional: true, includeOptional: true });
    await updateRecipe(recipeId, { ingredients: ingredients.map((line) => ({ ...line, note: '' })) });
    expect((await named('Leek')).optional).toBe(false);
  });
  it('refuses a line from another recipe', async () => {
    const other = await addRecipe({ name: 'Other', servings: 2 });
    await expect(setLineSettings(other.id, (await named('Onion')).id, { shareEaten: 1 })).rejects.toThrow('no longer in the recipe');
  });
});
