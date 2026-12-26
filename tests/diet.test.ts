import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import type { FoodPack, PackedFood } from '../src/domain/food-files';
import { NUTRIENTS, type Nutrient } from '../src/domain/nutrients';
import { addDoses, dailyDoses, doseAmount, doseProblem, overLimits, type Dose } from '../src/domain/supplements';
import { forOneMeal } from '../src/domain/targets';
import { describeOver, showFoodAmount, showTimes } from '../src/lib/diet-text';
import { showMealShare } from '../src/lib/nutrition-text';
import { getRestOfDiet, getSupplement, listMeasures, saveRegularFood, saveSupplement, setDietSettings, setRegularFoodArchived, setSupplementArchived } from '../src/services/diet';
import { importFoodData, searchFoods } from '../src/services/foods';
import { suggestUsdaFoods } from '../src/services/ingredient-foods';
import { getMyTargets, getNutritionProfile, setNutritionProfile } from '../src/services/targets';
import { emptyDatabase } from './helpers';

// Made-up foods, weights and values.
const food = (id: string, name: string, values: Partial<Record<Nutrient, string>>, measures: [string, string][] = []): PackedFood => ({
  id, name, otherNames: '', group: 'Test', ediblePercent: '100', measures: measures.map(([label, grams]) => ({ label, grams, density: null })),
  values: Object.entries(values).map(([nutrient, amount]) => ({ nutrient: nutrient as Nutrient, amount, unit: NUTRIENTS[nutrient as Nutrient].unit, kind: 'value' as const, code: '' })),
});
const pack: FoodPack = { format: 1, sources: [
  { source: 'nzfcd', release: 'one', retention: [], foods: [
    food('T1', 'Milk, plain', { calcium: '120', protein: '4', retinol: '40' }, [['1 cup', '250']]), food('T2', 'Bread, plain', { protein: '10', sodium: '400', folic_acid: '200' }, [['1 slice', '40']]), food('T3', 'Apple, raw', { protein: '0' }),
  ] },
  { source: 'usda_sr', release: 'one', retention: [], foods: [food('U1', 'Milk, whole', { vitamin_k: '2' }, [['1 cup', '244'], ['1 fl oz', '30']]), food('U2', 'Apples, dried', { vitamin_k: '3' }), food('U3', 'Apples, raw', { vitamin_k: '1' })] },
] };
const idOf = async (query: string, source: 'nzfcd' | 'usda_sr' = 'nzfcd') => (await searchFoods({ query, source }))[0]!.id;
const thirtyFive = { dateOfBirth: '1991-01-01', sex: 'female' as const };
const TODAY = '2026-12-25';
const dose = (nutrient: Dose['nutrient'], amount: number, unit: Dose['unit'], form: Dose['form'] = null): Dose => ({ nutrient, amount, unit, form });
const daily = (...doses: Dose[]) => dailyDoses([{ name: 'Test', timesPerWeek: 7, doses }]);

beforeEach(async () => { await emptyDatabase(); await importFoodData(gzipSync(JSON.stringify(pack))); });

describe('supplement doses', () => {
  it('converts units', () => {
    expect([doseAmount(dose('vitamin_d', 1000, 'IU')), doseAmount(dose('vitamin_a', 1000, 'IU', 'retinol')), doseAmount(dose('vitamin_b12', 1, 'mg')), doseAmount(dose('magnesium', 0.3, 'g')), doseAmount(dose('epa', 180, 'mg'))]).toEqual([25, 300, 1000, 300, 0.18]);
  });
  it('refuses IU where it has no single meaning, and a form of something else', () => {
    expect(doseProblem(dose('magnesium', 1, 'IU'))).toMatch('vitamins A and D');
    expect(doseProblem(dose('vitamin_e', 1, 'IU'))).toMatch('mg');
    expect(doseProblem(dose('vitamin_a', 1, 'IU', 'beta_carotene'))).toMatch('not IU');
    expect(doseProblem(dose('iron', 1, 'mg', 'retinol'))).toMatch('another nutrient');
    expect(doseProblem(dose('vitamin_d', 1, 'IU'))).toBeNull();
  });
  it('allows for the form when counting towards a target', () => {
    const total = addDoses(daily(dose('folate', 300, 'µg', 'folic_acid'), dose('vitamin_a', 600, 'µg', 'beta_carotene'), dose('vitamin_e', 100, 'mg', 'dl_alpha'), dose('epa', 0.18, 'g'), dose('dha', 0.12, 'g')));
    expect(total.folate).toBeCloseTo(500);
    expect(total.vitamin_a).toBeCloseTo(100);
    expect(total.vitamin_e).toBeCloseTo(74);
    expect(total.long_omega3).toBeCloseTo(0.3);
  });
  it('averages over the week', () => {
    expect(dailyDoses([{ name: 'Weekly', timesPerWeek: 1, doses: [dose('vitamin_d', 70, 'µg')] }])[0]!.amount).toBeCloseTo(10);
  });
});

describe('upper limits', () => {
  const over = async (foods: Partial<Record<Nutrient, number>>, ...doses: Dose[]) => {
    await setNutritionProfile(thirtyFive);
    return overLimits((await getMyTargets(undefined, TODAY))!.targets, (nutrient) => foods[nutrient] ?? 0, daily(...doses));
  };
  it('adds food and supplements together, and allows exactly the limit', async () => {
    expect(await over({ iron: 20 }, dose('iron', 25, 'mg'))).toEqual([]);
    expect(await over({ iron: 21 }, dose('iron', 25, 'mg'))).toMatchObject([{ nutrient: 'iron', food: 21, supplements: 25, total: 46, limit: 45 }]);
  });
  it('counts supplements only for magnesium', async () => {
    expect(await over({ magnesium: 900 }, dose('magnesium', 350, 'mg'))).toEqual([]);
    expect(await over({ magnesium: 900 }, dose('magnesium', 400, 'mg'))).toMatchObject([{ nutrient: 'magnesium', food: 0, total: 400 }]);
  });
  it('counts retinol, not beta-carotene or vegetables', async () => {
    expect(await over({ vitamin_a: 9000, retinol: 100 }, dose('vitamin_a', 30_000, 'µg', 'beta_carotene'))).toEqual([]);
    expect(await over({ retinol: 1500 }, dose('vitamin_a', 1600, 'µg', 'retinol'))).toMatchObject([{ nutrient: 'vitamin_a', total: 3100 }]);
  });
  it('counts folic acid as written, not as folate equivalents', async () => {
    expect(await over({ folate: 2000, folic_acid: 100 }, dose('folate', 800, 'µg', 'folic_acid'))).toEqual([]);
    expect(await over({ folic_acid: 300 }, dose('folate', 800, 'µg', 'folic_acid'))).toMatchObject([{ nutrient: 'folate', total: 1100 }]);
  });
  it('has a separate limit for each kind of vitamin B3', async () => {
    expect(await over({ niacin: 50 }, dose('niacin', 500, 'mg', 'nicotinamide'))).toEqual([]);
    expect(await over({}, dose('niacin', 1000, 'mg', 'nicotinamide'))).toMatchObject([{ label: 'Vitamin B3 as nicotinamide', limit: 900 }]);
    expect(await over({}, dose('niacin', 50, 'mg', 'nicotinic_acid'))).toMatchObject([{ label: 'Vitamin B3', limit: 35 }]);
  });
  it('is careful when the label does not say the form', async () => {
    expect(await over({}, dose('niacin', 50, 'mg'))).toMatchObject([{ limit: 35 }]);
    expect(await over({}, dose('folate', 1100, 'µg'))).toMatchObject([{ limit: 1000 }]);
  });
  it('names a limit that is not an official upper level for what it is', async () => {
    expect((await over({ sodium: 2400 }, dose('vitamin_c', 1500, 'mg'))).map((item) => describeOver(item))).toEqual([
      { title: 'Sodium is more than the amount to stay under', detail: 'An average day has at least 2,400 mg from regular foods. Aim for less than 2,000 mg.' },
      { title: 'Vitamin C is over the suggested maximum', detail: 'An average day has at least 1,500 mg from supplements. No official upper limit. Suggested maximum 1,000 mg.' },
    ]);
  });
});

describe('regular foods', () => {
  it('uses a measure from the database and says where its weight came from', async () => {
    const [milk, usda] = [await idOf('milk'), await idOf('milk', 'usda_sr')];
    expect(await listMeasures(milk, usda)).toEqual([{ label: '1 cup', grams: 250, from: 'FOODfiles T1' }, { label: '1 fl oz', grams: 30, from: 'USDA U1' }]);
    const { before, after } = await saveRegularFood(null, { foodId: milk, usdaFoodId: usda, quantity: 0.5, measure: '1 cup', timesPerWeek: 14 });
    expect([before, after.grams, after.measureFrom, showFoodAmount(after), showTimes(after.timesPerWeek)]).toEqual([null, 125, 'FOODfiles T1', '0.5 × 1 cup, 125 g', 'twice a day']);
  });
  it('averages a day, and treats a missing value as missing, not zero', async () => {
    await saveRegularFood(null, { foodId: await idOf('milk'), usdaFoodId: await idOf('milk', 'usda_sr'), quantity: 1, measure: '1 cup', timesPerWeek: 7 });
    await saveRegularFood(null, { foodId: await idOf('bread'), quantity: 70, timesPerWeek: 3.5 });
    const rows = Object.fromEntries((await getRestOfDiet()).averageDay.food.map((row) => [row.key, row]));
    expect(rows.protein).toMatchObject({ amount: 13.5, coverage: 1, enough: true });
    expect(rows.calcium).toMatchObject({ amount: 300, coverage: 0.5, enough: false });
    expect(rows.vitamin_k!.amount).toBeCloseTo(5);
    expect(rows.zinc).toMatchObject({ amount: null, enough: false });
  });
  it('changes one, and stops counting it without deleting it', async () => {
    const foodId = await idOf('bread');
    const { after } = await saveRegularFood(null, { foodId, quantity: 2, measure: '1 slice', timesPerWeek: 7 });
    expect(await saveRegularFood(after.id, { foodId, quantity: 3, measure: '1 slice', timesPerWeek: 5 })).toMatchObject({ before: { grams: 80 }, after: { id: after.id, grams: 120, timesPerWeek: 5 } });
    expect((await setRegularFoodArchived(after.id, true)).after.archivedAt).not.toBeNull();
    const stopped = await getRestOfDiet();
    expect([stopped.foods.length, stopped.stopped.foods.length, stopped.averageDay.food[0]!.amount]).toEqual([0, 1, null]);
    await setRegularFoodArchived(after.id, false);
    expect((await getRestOfDiet()).foods).toHaveLength(1);
  });
  it('refuses a measure the food does not have, a USDA main food and odd amounts', async () => {
    const [milk, usda] = [await idOf('milk'), await idOf('milk', 'usda_sr')];
    const base = { foodId: milk, quantity: 1, timesPerWeek: 7 };
    await expect(saveRegularFood(null, { ...base, measure: '1 bucket' })).rejects.toThrow('no weight');
    await expect(saveRegularFood(null, { ...base, foodId: usda })).rejects.toThrow('New Zealand database');
    await expect(saveRegularFood(null, { ...base, usdaFoodId: milk })).rejects.toThrow('USDA food');
    await expect(saveRegularFood(null, { ...base, quantity: 0 })).rejects.toThrow('above zero');
    await expect(saveRegularFood('nope', base)).rejects.toThrow('does not exist');
    expect((await getRestOfDiet()).foods).toEqual([]);
  });
  it('does not take vitamin K for a fresh food from a dried one', async () => {
    expect((await suggestUsdaFoods('apple', 'Apple, raw')).foods.map(({ name }) => name)).toEqual(['Apples, raw']);
  });
});

describe('supplements', () => {
  it('saves, changes and stops one, with before and after', async () => {
    const { after } = await saveSupplement(null, { name: 'Magnesium', timesPerWeek: 7, doses: [{ nutrient: 'magnesium', amount: 400, unit: 'mg' }] });
    await setNutritionProfile(thirtyFive);
    expect((await getRestOfDiet()).over).toMatchObject([{ nutrient: 'magnesium', supplements: 400 }]);
    expect(await saveSupplement(after.id, { name: 'Magnesium', timesPerWeek: 3, doses: [{ nutrient: 'magnesium', amount: 400, unit: 'mg' }, { nutrient: 'vitamin_d', amount: 1000, unit: 'IU' }] })).toMatchObject({ before: { timesPerWeek: 7 }, after: { id: after.id, timesPerWeek: 3 } });
    expect((await getSupplement(after.id)).doses.map(({ nutrient }) => nutrient)).toEqual(['magnesium', 'vitamin_d']);
    expect((await getRestOfDiet()).over).toEqual([]);
    await setSupplementArchived(after.id, true);
    expect(await getRestOfDiet()).toMatchObject({ supplements: [], averageDay: { supplements: {} }, stopped: { supplements: [{ name: 'Magnesium' }] } });
  });
  it('keeps food and supplements apart', async () => {
    await saveRegularFood(null, { foodId: await idOf('milk'), quantity: 100, timesPerWeek: 7 });
    await saveSupplement(null, { name: 'Calcium', timesPerWeek: 7, doses: [{ nutrient: 'calcium', amount: 500, unit: 'mg' }] });
    const { averageDay } = await getRestOfDiet();
    expect([averageDay.food.find(({ key }) => key === 'calcium')!.amount, averageDay.supplements.calcium]).toEqual([120, 500]);
  });
  it('refuses an empty one, repeats and wrong units', async () => {
    const save = (doses: Dose[]) => saveSupplement(null, { name: 'Test', timesPerWeek: 7, doses });
    await expect(save([])).rejects.toThrow('at least one');
    await expect(save([dose('iron', 1, 'mg'), dose('iron', 2, 'mg')])).rejects.toThrow('listed twice');
    await expect(save([dose('iron', 1, 'IU')])).rejects.toThrow('doses 1: IU only works');
  });
});

describe('comparing one meal', () => {
  it('starts at about a third, ticked off, and keeps both when your age is edited', async () => {
    await expect(setDietSettings({ mealShare: 40 })).rejects.toThrow('date of birth');
    await setNutritionProfile(thirtyFive);
    expect(await getNutritionProfile()).toMatchObject({ mealShare: 33, mealsPerDay: 2, coversMost: false });
    expect(await setDietSettings({ mealShare: 40, mealsPerDay: 1.5, coversMost: true })).toMatchObject({ before: { mealShare: 33, mealsPerDay: 2 }, after: { mealShare: 40, mealsPerDay: 1.5, coversMost: true } });
    await setNutritionProfile({ ...thirtyFive, proteinTarget: 120 });
    expect(await getNutritionProfile()).toMatchObject({ mealShare: 40, mealsPerDay: 1.5, coversMost: true, proteinTarget: 120 });
    await expect(setDietSettings({ mealShare: 0 })).rejects.toThrow('1 to 100');
    await expect(setDietSettings({ mealsPerDay: 0 })).rejects.toThrow('0.1 to 10');
  });
  it('uses your protein target, and the most to have for sodium', async () => {
    await setNutritionProfile({ ...thirtyFive, proteinTarget: 120 });
    const target = async (key: string) => (await getMyTargets(undefined, TODAY))!.targets.find(({ nutrient }) => nutrient === key)!;
    expect(forOneMeal(await target('protein'), 25)).toEqual({ amount: 30, most: false });
    expect(forOneMeal(await target('sodium'), 25)).toEqual({ amount: 500, most: true });
    expect(showMealShare(45, await target('protein'), 25)).toBe('150% of one meal’s share, 30 g');
    expect(showMealShare(400, await target('sodium'), 25)).toBe('80% of the most for one meal, 500 mg');
  });
});
