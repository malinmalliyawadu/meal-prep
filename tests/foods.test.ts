import { gzipSync } from 'node:zlib';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../src/db';
import { foods, retentionFactors } from '../src/db/schema';
import type { FoodPack, PackedFood } from '../src/domain/food-files';
import { NUTRIENT_KEYS } from '../src/domain/nutrients';
import { getFood, getFoodData, importFoodData, searchFoods } from '../src/services/foods';
import { emptyDatabase } from './helpers';

// Made-up foods and values.
const food = (id: string, name: string, more: Partial<PackedFood> = {}): PackedFood => ({ id, name, otherNames: '', group: 'Test', ediblePercent: null, values: [], measures: [], ...more });
const root = food('X9001', 'Onion, test, raw', {
  otherNames: 'Kūmara cousin', ediblePercent: '90', measures: [{ label: '1 onion', grams: '100', density: null }],
  values: [{ nutrient: 'iron', amount: '0.125', unit: 'mg', kind: 'value', code: 'source z' }, { nutrient: 'vitamin_d', amount: '0', unit: 'µg', kind: 'presumed_zero', code: 'source p' }],
});
const pack = (list: PackedFood[], release = 'one'): FoodPack => ({ format: 1, sources: [{ source: 'nzfcd', release, foods: list, retention: [{ classification: 'ROOTS', method: 'BAKED', component: 'VITC', factor: '0.8' }] }] });
const load = (content: unknown) => importFoodData(gzipSync(JSON.stringify(content)));

beforeEach(emptyDatabase);

describe('importing', () => {
  it('stores each value with its source, and shows missing ones as missing, not zero', async () => {
    expect(await load(pack([root]))).toMatchObject([{ source: 'nzfcd', release: 'one', foods: 1 }]);
    const [found] = await searchFoods({ query: 'onion' });
    const saved = await getFood(found!.id);
    expect(saved).toMatchObject({ source: 'nzfcd', sourceFoodId: 'X9001', release: 'one', ediblePercent: 90, measures: [{ label: '1 onion', grams: 100, density: null }] });
    const value = (key: string) => saved.nutrients.find((entry) => entry.nutrient === key)!.value;
    expect(saved.nutrients).toHaveLength(NUTRIENT_KEYS.length);
    expect(value('iron')).toMatchObject({ amount: 0.125, unit: 'mg', kind: 'value', sourceCode: 'source z' });
    expect(value('vitamin_d')).toMatchObject({ amount: 0, kind: 'presumed_zero' });
    expect(value('iodine')).toBeNull();
  });
  it('keeps food ids when loaded again, replaces values, and keeps foods a new release drops', async () => {
    await load(pack([root, food('X9002', 'Onion, dropped')]));
    const before = await searchFoods({ query: 'onion' });
    const id = before.find((item) => item.sourceFoodId === 'X9001')!.id;
    await load(pack([{ ...root, values: [{ ...root.values[0]!, amount: '0.5' }] }], 'two'));
    expect((await searchFoods({ query: 'onion' })).map((item) => [item.id, item.release])).toEqual([[id, 'two']]);
    expect((await getFood(id)).nutrients.flatMap(({ nutrient, value }) => (value ? [[nutrient, value.amount]] : []))).toEqual([['iron', 0.5]]);
    const dropped = await getFood(before.find((item) => item.sourceFoodId === 'X9002')!.id);
    expect(dropped).toMatchObject({ release: 'one', retiredAt: expect.any(Date) });
    await load(pack([root, food('X9002', 'Onion, dropped')], 'three'));
    expect((await getFood(dropped.id)).retiredAt).toBeNull();
    expect(await getDb().select().from(retentionFactors)).toHaveLength(1);
  });
  it.each([
    ['a wrong unit', pack([{ ...root, values: [{ ...root.values[0]!, unit: 'µg' }] }])], ['a negative value', pack([{ ...root, values: [{ ...root.values[0]!, amount: '-1' }] }])],
    ['a food listed twice', pack([root, root])], ['a value listed twice', pack([{ ...root, values: [root.values[0]!, root.values[0]!] }])],
    ['no foods', pack([])], ['another shape', { hello: 1 }],
  ])('refuses %s and changes nothing', async (_, content) => {
    await load(pack([root]));
    await expect(load(content)).rejects.toThrow();
    expect(await getFoodData()).toMatchObject([{ release: 'one', foods: 1 }]);
    expect(await getDb().select().from(foods).where(eq(foods.sourceFoodId, 'X9001'))).toHaveLength(1);
  });
  it('refuses a file that is not food data', async () => {
    await expect(importFoodData(new TextEncoder().encode('hello'))).rejects.toThrow('not a food data file');
  });
});

describe('searching', () => {
  beforeEach(() => load(pack([root, food('X1', 'Soup, onion'), food('X2', 'Coriander, leaf'), food('X3', 'Tomatoes, canned'), food('X4', 'Rice, white, raw'), food('X5', 'Licorice, 100% (test)')])));
  const names = async (query: string) => (await searchFoods({ query })).map((item) => item.name);
  it('puts foods that start with the word first, and matches whole words only', async () => {
    expect(await names('Onions')).toEqual(['Onion, test, raw', 'Soup, onion']);
    expect(await names('rice')).toEqual(['Rice, white, raw']);
  });
  it('finds overseas names, plurals, words in any order and names without macrons', async () => {
    expect(await names('cilantro')).toEqual(['Coriander, leaf']);
    expect(await names('canned tomato')).toEqual(['Tomatoes, canned']);
    expect(await names('kumara')).toEqual(['Onion, test, raw']);
  });
  it('treats symbols as text', async () => {
    expect(await names('.*')).toEqual([]);
    expect(await names('(100%)')).toEqual(['Licorice, 100% (test)']);
  });
});
