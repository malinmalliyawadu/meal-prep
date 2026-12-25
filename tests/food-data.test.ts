import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import type { FoodPack } from '../src/domain/food-files';
import { COOKING_KINDS } from '../src/domain/cooking';
import { suggestFoods } from '../src/domain/food-match';
import { usuallyWeighedAs, weigh } from '../src/domain/food-weight';
import { parseIngredientLine } from '../src/domain/ingredient-line';
import { toMetric } from '../src/domain/units';
import { getFood, getFoodData, importFoodData, searchFoods } from '../src/services/foods';
import { getRecipeAmounts, setIngredientMatch } from '../src/services/ingredient-foods';
import { getRecipeNutrition } from '../src/services/nutrition';
import { addRecipe } from '../src/services/recipes';
import { emptyDatabase } from './helpers';

// Runs only where the real data has been packed. It is not in this repository.
const path = 'food-data/food-data.json.gz';
describe.skipIf(!existsSync(path))('the real food data', () => {
  let pack: FoodPack;
  beforeAll(async () => {
    await emptyDatabase();
    const file = readFileSync(path);
    pack = JSON.parse(gunzipSync(file).toString('utf8')) as FoodPack;
    await importFoodData(file);
  });
  it('loads every food', async () => {
    expect((await getFoodData()).map(({ source, foods }) => [source, foods])).toEqual([['nzfcd', 2857], ['usda_sr', 5054]]);
  });
  // The counts are published in Appendix 1 of the FOODfiles 2024 data manual.
  it.each([['iodine', 2857], ['selenium', 2857], ['fibre', 2855], ['ala', 1745], ['epa', 1561], ['dha', 1551], ['dpa', 1538], ['vitamin_k', 114]])('has %s for as many foods as the manual says', (nutrient, count) => {
    expect(pack.sources[0]!.foods.filter((food) => food.values.some((value) => value.nutrient === nutrient))).toHaveLength(count);
  });
  it('saves the same values as the file', async () => {
    for (const id of ['X260', 'X1130', 'P10005', 'J10001']) {
      const packed = pack.sources[0]!.foods.find((food) => food.id === id)!;
      const found = (await searchFoods({ query: packed.name.split(',').slice(0, 2).join(' '), limit: 50 })).find((food) => food.sourceFoodId === id)!;
      const saved = await getFood(found.id);
      expect(saved.nutrients.flatMap(({ nutrient, value }) => (value ? [[nutrient, value.amount, value.kind]] : [])).sort()).toEqual(packed.values.map((value) => [value.nutrient, Number(value.amount), value.kind]).sort());
    }
  });

  /** Real recipe lines, the food they should find, and the grams of it. Worked out from the source files. */
  it.each([
    ['2 onions', 'X1130', 348], ['1 small onion', 'X1130', 70], ['3 cloves garlic', 'X260', 9], ['1 red capsicum', 'X1048', 167], ['1 green capsicum', 'X1049', 132], ['500 g potatoes', 'X100', 420],
    ['1 lime', 'L10143', 44], ['4 eggs', 'G1016', 220], ['600 g chicken thighs', 'M10055', 600], ['500 g beef mince', 'M1232', 500], ['1 cup long grain rice', 'E1077', 223], ['4 cups cooked rice', 'E1078', 632],
    ['1 can (400 g) chickpeas', 'X1146', 240], ['1 can (400 g) brown lentils', 'X10044', 276], ['2 x 400g cans crushed tomatoes', 'X1124', 800], ['3 tbsp soy sauce', 'S1014', 52.8], ['1 tsp cumin', 'P33', 1.86],
    ['1 tsp salt', 'P10005', 5.9], ['1 tbsp olive oil', 'J10001', 14], ['300 g spaghetti', 'E1063', 300], ['1/2 cup greek yoghurt', 'F10027', 126.25], ['8 tortillas', 'A1179', 304.8],
  ])('reads "%s"', (text, id, expected) => {
    const parsed = parseIngredientLine(text);
    const amount = toMetric(parsed.quantity, parsed.unit);
    const find = (source: 'nzfcd' | 'usda_sr') => suggestFoods(parsed.name, foodsOf(source), { source, canned: amount.unit === 'can' })[0]!;
    const { food, confidence } = find('nzfcd');
    expect([food.id, confidence]).toEqual([id, expect.stringMatching(/high|medium/)]);
    const extra = suggestFoods(parsed.name, foodsOf('usda_sr'), { source: 'usda_sr', canned: amount.unit === 'can' })[0]?.food ?? null;
    expect(weigh({ ...amount, note: parsed.note, originalText: text }, food, extra, [], usuallyWeighedAs(food)).grams).toBeCloseTo(expected, 1);
  });
  it('has every cooking loss we use', () => {
    const listed = new Set(pack.sources[0]!.retention.map(({ classification, method }) => `${classification}|${method}`));
    expect(Object.values(COOKING_KINDS).flatMap(({ losses }) => Object.values(losses).map((pair) => pair.join('|'))).filter((pair) => !listed.has(pair))).toEqual([]);
  });

  /** Worked out separately, straight from the FOODfiles text files: value x grams / 100 x share kept, added up and divided by 4. */
  it('agrees with a recipe worked out by hand', async () => {
    const { id } = await addRecipe({ name: 'Bolognese', servings: 4, ingredients: [
      { name: 'Beef mince', quantity: 500, unit: 'g' }, { name: 'Onion', quantity: 2 }, { name: 'Crushed tomatoes', quantity: 1, unit: 'can', note: '400 g' }, { name: 'Spaghetti', quantity: 300, unit: 'g' }, { name: 'Olive oil', quantity: 14, unit: 'g' },
    ] });
    for (const { ingredientId, canned, match } of (await getRecipeAmounts(id)).lines) await setIngredientMatch({ ingredientId, canned, foodId: match.food!.id, usdaFoodId: null });
    const { foods, nutrients } = await getRecipeNutrition(id);
    expect(foods.map(({ foodId, grams }) => [foodId, grams])).toEqual([['M1232', 500], ['X1130', 348], ['X1124', 400], ['E1063', 300], ['J10001', 14]]);
    const amounts = Object.fromEntries(nutrients.map(({ key, amount }) => [key, amount]));
    for (const [key, expected] of Object.entries({ energy: 2323.35, protein: 36.4828, fibre: 6.516, iron: 4.5053, zinc: 7.6537, vitamin_c: 11.1994, vitamin_b12: 1.6875, folate: 17.675, selenium: 15.984, long_omega3: 0.0375 })) expect(amounts[key], key).toBeCloseTo(expected, 3);
    expect(amounts.vitamin_k).toBeNull();
  });
  const foodsOf = (key: 'nzfcd' | 'usda_sr') => pack.sources.find(({ source }) => source === key)!.foods.map((food) => ({
    id: food.id, source: key, sourceFoodId: food.id, name: food.name, otherNames: food.otherNames, foodGroup: food.group, ediblePercent: food.ediblePercent === null ? null : Number(food.ediblePercent),
    measures: food.measures.map((measure) => ({ label: measure.label, grams: measure.grams === null ? null : Number(measure.grams), density: measure.density === null ? null : Number(measure.density) })),
  }));
});
