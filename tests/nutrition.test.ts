import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { cookingOf } from '../src/domain/cooking';
import type { FoodPack, PackedFood, PackedValue } from '../src/domain/food-files';
import { NUTRIENTS, type Nutrient, type ValueKind } from '../src/domain/nutrients';
import { addUp, isSalty, type NutritionLine } from '../src/domain/nutrition';
import { showAmount, showContributors, showCoverage } from '../src/lib/nutrition-text';
import { importFoodData } from '../src/services/foods';
import { getRecipeAmounts, setIngredientMatch, setLineSettings } from '../src/services/ingredient-foods';
import { getRecipeNutrition } from '../src/services/nutrition';
import { addRecipe, updateRecipe } from '../src/services/recipes';
import { emptyDatabase } from './helpers';

const line = (id: string, grams: number | null, values: Partial<Record<Nutrient, number | [number, ValueKind, number?]>>, more: Partial<NutritionLine> = {}): NutritionLine => ({
  id, name: id, matters: true, counted: true, grams, ...more,
  values: Object.fromEntries(Object.entries(values).map(([key, value]) => { const [amount, kind, kept] = Array.isArray(value) ? value : [value, 'value' as const]; return [key, { amount, kind, kept: kept ?? 1 }]; })),
});
const row = (lines: NutritionLine[], key: string, portions = 1, salt: string[] = []) => addUp(lines, portions, salt).find((item) => item.key === key)!;

describe('adding up a recipe', () => {
  it('works per 100 g, divides into portions and takes off cooking losses', () => {
    expect(row([line('a', 200, { iron: 3 }), line('b', 50, { iron: [4, 'value', 0.5] })], 'iron', 2)).toMatchObject({ amount: 3.5, coverage: 1, enough: true, contributors: [{ id: 'a', amount: 3 }, { id: 'b', amount: 0.5 }] });
  });
  it('lowers coverage for a missing value and never calls it zero', () => {
    expect(row([line('a', 100, { iron: 3 }), line('b', 100, {})], 'iron')).toMatchObject({ amount: 3, coverage: 0.5, enough: false });
    expect(row([line('a', 100, {})], 'iron')).toMatchObject({ amount: null, coverage: 0, enough: false });
  });
  it('counts a real zero as known', () => {
    expect(row([line('a', 100, { iron: [0, 'presumed_zero'] })], 'iron')).toMatchObject({ amount: 0, coverage: 1, enough: true, contributors: [] });
  });
  it('leaves out values the source does not trust, and says when a figure may be higher', () => {
    expect(row([line('a', 100, { iron: 3 }), line('b', 100, { iron: [9, 'uncertain'] })], 'iron')).toMatchObject({ amount: 3, coverage: 0.5 });
    expect(row([line('a', 100, { iron: [3, 'partial'] })], 'iron')).toMatchObject({ enough: true, mayBeHigher: true });
  });
  it('uses the lower of weight and number of ingredients', () => {
    expect(row([line('big', 900, { iron: 1 }), line('small', 100, {})], 'iron').coverage).toBe(0.5);
    expect(row([line('big', 900, {}), ...['a', 'b', 'c'].map((id) => line(id, 100 / 3, { iron: 1 }))], 'iron').coverage).toBeCloseTo(0.1);
  });
  it('has enough at exactly 80%, not below', () => {
    const four = ['a', 'b', 'c', 'd'].map((id) => line(id, 100, { iron: 1 }));
    expect(row([...four, line('e', 100, {})], 'iron').enough).toBe(true);
    expect(row([...four, line('e', 101, {})], 'iron').enough).toBe(false);
  });
  it('counts unconfirmed foods and unknown weights against coverage, but not things that do not matter', () => {
    const known = line('a', 100, { iron: 1 });
    expect(row([known, line('b', 300, { iron: 5 }, { counted: false })], 'iron')).toMatchObject({ amount: 1, coverage: 0.25 });
    expect(row([known, line('b', null, {}, { counted: false })], 'iron').coverage).toBe(0.5);
    expect(row([known, line('water', null, {}, { counted: false, matters: false })], 'iron').coverage).toBe(1);
  });
  it('knows an unmeasured amount of a food with none of something adds nothing', () => {
    const salt = line('salt', null, { iron: 0, sodium: 39000 }, { counted: false });
    expect(row([line('a', 100, { iron: 1, sodium: 5 }), salt], 'iron')).toMatchObject({ amount: 1, coverage: 1 });
    expect(row([line('a', 100, { iron: 1, sodium: 5 }), salt], 'sodium')).toMatchObject({ amount: 5, coverage: 0.5 });
  });
  it('needs EPA, DPA and DHA', () => {
    expect(row([line('a', 100, { epa: 0.2, dpa: 0.1, dha: 0.3 })], 'long_omega3').amount).toBeCloseTo(0.6);
    expect(row([line('a', 100, { epa: 0.2, dha: 0.3 })], 'long_omega3')).toMatchObject({ amount: null, enough: false });
  });
  it('will not give sodium or iodine when salt is unmeasured', () => {
    const food = [line('a', 100, { sodium: 5, iodine: 5, iron: 1 })];
    expect([row(food, 'sodium', 1, ['Salt']), row(food, 'iodine', 1, ['Salt']), row(food, 'iron', 1, ['Salt'])].map(({ enough }) => enough)).toEqual([false, false, true]);
    // Stock is salty but is not a dependable source of iodine either way.
    expect([row(food, 'sodium', 1, ['Beef stock']).unmeasured, row(food, 'iodine', 1, ['Beef stock']).unmeasured]).toEqual(['Beef stock', null]);
    expect(['Salt', 'Sea salt', 'Soy sauce', 'Unsalted butter', 'Tomatoes, no added salt'].map(isSalty)).toEqual([true, true, true, false, false]);
  });
});

describe('cooking', () => {
  const food = (name: string, foodGroup: string) => ({ source: 'nzfcd' as const, name, foodGroup });
  const onion = food('Onion, bulb vegetable, flesh, raw', 'Vegetables and pulses');
  it('assumes the usual way until told otherwise', () => {
    expect(cookingOf(onion, null)).toMatchObject({ method: 'simmered', assumed: true, loss: { classification: 'VEGETABLE,ROOTS', method: 'BOILED,WATER USED' } });
    expect(cookingOf(onion, 'fried')).toMatchObject({ assumed: false, loss: { method: 'STIR FRY' } });
    expect(cookingOf(onion, null, 'sliced, to serve')).toMatchObject({ method: 'raw', loss: null });
  });
  it('takes nothing off food that is already cooked, or has no published loss', () => {
    expect(cookingOf(food('Rice, white, boiled', 'Cereals'), null).loss).toBeNull();
    expect(cookingOf(food('Oil, olive', 'Fats and oils'), 'fried').loss).toBeNull();
    expect(cookingOf(food('Pork, shoulder roast, raw', 'Meat'), 'baked').loss).not.toBeNull();
  });
  it('is not fooled by "orange-flesh"', () => expect(cookingOf(food('Melon, orange-flesh, raw', 'Fruit'), 'baked').loss?.classification).toBe('FRUITS,FRESH(NOT CITRUS)'));
});

it('writes amounts plainly', () => {
  expect([2323.35, 36.48, 4.505, 0.123, 0.004, 0].map((amount) => showAmount(amount, 'g'))).toEqual(['2,323 g', '36 g', '4.5 g', '0.12 g', 'under 0.01 g', '0 g']);
  expect([showCoverage(0.7999), showCoverage(0.8)]).toEqual(['79%', '80%']);
  expect(showContributors(row([line('Beef', 100, { iron: 3 }), line('Leek', 100, { iron: 1 })], 'iron'))).toBe('Mostly beef 75%, leek 25%');
});

// Made-up values.
const value = (nutrient: Nutrient, amount: string, kind: ValueKind = 'value'): PackedValue => ({ nutrient, amount, unit: NUTRIENTS[nutrient].unit, kind, code: '' });
const packed = (id: string, name: string, group: string, values: PackedValue[]): PackedFood => ({ id, name, otherNames: '', group, ediblePercent: '100', values, measures: [] });
const pack: FoodPack = { format: 1, sources: [
  { source: 'nzfcd', release: 'one', retention: [{ classification: 'VEGETABLE,ROOTS', method: 'BOILED,WATER USED', component: 'VITC', factor: '0.75' }, { classification: 'VEGETABLE,ROOTS', method: 'STIR FRY', component: 'VITC', factor: '0.8' }], foods: [
    packed('X1', 'Onion, brown, fresh, raw', 'Vegetables and pulses', [value('vitamin_c', '8'), value('protein', '1'), value('sodium', '2'), value('vitamin_k', '99', 'uncertain')]),
    packed('J1', 'Oil, olive', 'Fats and oils', [value('protein', '0', 'presumed_zero'), value('vitamin_c', '0', 'presumed_zero'), value('sodium', '0')]),
    packed('P1', 'Salt, iodised', 'Salt, stock, herbs and spices', [value('sodium', '39000')]),
  ] },
  { source: 'usda_sr', release: 'one', retention: [], foods: [packed('U1', 'Onions, raw', 'Vegetables', [value('vitamin_k', '0.4')])] },
] };

describe('a saved recipe', () => {
  let id: string;
  const ingredients = [{ name: 'Onion', quantity: 400, unit: 'g' as const }, { name: 'Olive oil', quantity: 100, unit: 'g' as const }, { name: 'Salt' }, { name: 'Water', quantity: 1, unit: 'l' as const }];
  const nutrient = async (key: string) => (await getRecipeNutrition(id)).nutrients.find((item) => item.key === key)!;
  const lineNamed = async (name: string) => (await getRecipeAmounts(id)).lines.find((item) => item.name === name)!;
  beforeEach(async () => {
    await emptyDatabase();
    await importFoodData(gzipSync(JSON.stringify(pack)));
    id = (await addRecipe({ name: 'Onions', servings: 4, ingredients })).id;
  });
  const confirm = async (...names: string[]) => { for (const name of names) { const { ingredientId, match } = await lineNamed(name); await setIngredientMatch({ ingredientId, foodId: match.food!.id, usdaFoodId: match.usdaFood?.id ?? null }); } };

  it('shows nothing until foods are confirmed', async () => {
    expect(await getRecipeNutrition(id)).toMatchObject({ ingredients: { counted: 0, total: 3 }, notCounted: ['Onion', 'Olive oil', 'Salt'] });
    expect(await nutrient('protein')).toMatchObject({ amount: null, enough: false });
  });
  it('uses confirmed foods, cooking losses and USDA vitamin K, with the source of each', async () => {
    await confirm('Onion', 'Olive oil');
    expect(await nutrient('vitamin_c')).toMatchObject({ amount: 6, coverage: 2 / 3, enough: false }); // 8 x 4 x 0.75 / 4
    expect(await nutrient('protein')).toMatchObject({ amount: 1 });
    expect(await nutrient('vitamin_k')).toMatchObject({ amount: 0.4 });
    expect((await getRecipeNutrition(id)).foods).toMatchObject([{ ingredient: 'Onion', source: 'nzfcd', foodId: 'X1', grams: 400 }, { foodId: 'J1' }]);
  });
  it('leaves sodium out while salt has no amount, even if salt is left out', async () => {
    await confirm('Onion', 'Olive oil');
    const salt = await lineNamed('Salt');
    await setIngredientMatch({ ingredientId: salt.ingredientId, foodId: null });
    expect(await nutrient('protein')).toMatchObject({ coverage: 1, enough: true });
    expect(await nutrient('sodium')).toMatchObject({ unmeasured: 'Salt', enough: false });
    expect((await getRecipeNutrition(id)).leftOut).toEqual(['Salt']);
    await setLineSettings(id, salt.id, { shareEaten: 0 });
    expect(await nutrient('sodium')).toMatchObject({ unmeasured: null, enough: true });
  });
  it('changes with the cooking method, which stays when the recipe is saved again', async () => {
    await confirm('Onion');
    const onion = await lineNamed('Onion');
    expect(await setLineSettings(id, onion.id, { cookingMethod: 'fried' })).toMatchObject({ before: { cookingMethod: null }, after: { cookingMethod: 'fried', shareEaten: 100 } });
    expect((await nutrient('vitamin_c')).amount).toBeCloseTo(6.4);
    await updateRecipe(id, { ingredients: [...ingredients].reverse() });
    expect((await lineNamed('Onion')).cookingMethod).toBe('fried');
    await setLineSettings(id, onion.id, { cookingMethod: null });
    expect((await nutrient('vitamin_c')).amount).toBeCloseTo(6);
    expect((await getRecipeNutrition(id)).assumedCooking).toEqual(['Onion']);
  });
});
