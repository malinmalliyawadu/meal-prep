import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../src/db';
import { nutrientTargets } from '../src/db/schema';
import { todayInNz } from '../src/domain/dates';
import { NUTRITION_ROWS } from '../src/domain/nutrition';
import { ageOn, pickTargets, SEXES } from '../src/domain/targets';
import { describeLimit } from '../src/lib/nutrition-text';
import { getMyTargets, getNutritionProfile, setNutritionProfile } from '../src/services/targets';
import { emptyDatabase } from './helpers';

const TODAY = '2026-12-25';
const bornAt = (age: number) => `${2026 - age}-01-01`;
beforeEach(emptyDatabase);

describe('the official targets', () => {
  it('has exactly one row for each nutrient at every adult age', async () => {
    const all = await getDb().select().from(nutrientTargets);
    for (const sex of SEXES) for (let age = 19; age <= 120; age++) {
      const names = pickTargets(all.filter((row) => row.sex === sex), age, null).map((row) => row.nutrient);
      expect([names.length, new Set(names).size], `${sex} ${age}`).toEqual([23, 23]);
    }
  });
  it('uses the same units as the nutrition figures, and names its source', async () => {
    for (const row of await getDb().select().from(nutrientTargets)) {
      expect(row.unit, row.nutrient).toBe(NUTRITION_ROWS[row.nutrient].unit);
      expect(row.sourceUrl).toMatch(/^https:\/\/www\.eatforhealth\.gov\.au\/nutrient-reference-values\/nutrients\//);
    }
  });

  // Read by eye from each page on 25 December 2026, separately from the rows in the migration. [recommended or adequate, average need]
  const FIGURES = {
    'female 35': { protein: [46, 37], fibre: [25, null], ala: [0.8, null], long_omega3: [0.09, null], calcium: [1000, 840], iron: [18, 8], magnesium: [320, 265], zinc: [8, 6.5], potassium: [2800, null], sodium: [920, null], selenium: [60, 50], iodine: [150, 100], vitamin_a: [700, 500], vitamin_c: [45, 30], vitamin_d: [5, null], vitamin_e: [7, null], vitamin_k: [60, null], thiamin: [1.1, 0.9], riboflavin: [1.1, 0.9], niacin: [14, 11], vitamin_b6: [1.3, 1.1], vitamin_b12: [2.4, 2], folate: [400, 320] },
    'female 60': { calcium: [1300, 1100], iron: [8, 5], vitamin_d: [10, null], vitamin_b6: [1.5, 1.3] },
    'male 25': { protein: [64, 52], fibre: [30, null], ala: [1.3, null], long_omega3: [0.16, null], calcium: [1000, 840], iron: [8, 6], magnesium: [400, 330], zinc: [14, 12], potassium: [3800, null], sodium: [920, null], selenium: [70, 60], iodine: [150, 100], vitamin_a: [900, 625], vitamin_c: [45, 30], vitamin_d: [5, null], vitamin_e: [10, null], vitamin_k: [70, null], thiamin: [1.2, 1], riboflavin: [1.3, 1.1], niacin: [16, 12], vitamin_b6: [1.3, 1.1], vitamin_b12: [2.4, 2], folate: [400, 320] },
    'male 75': { protein: [81, 65], calcium: [1300, 1100], magnesium: [420, 350], vitamin_d: [15, null], riboflavin: [1.6, 1.3], vitamin_b6: [1.7, 1.4] },
  };
  it.each(Object.entries(FIGURES))('matches the pages for a %s year old', async (who, figures) => {
    const [sex, age] = who.split(' ') as ['female' | 'male', string];
    await setNutritionProfile({ dateOfBirth: bornAt(Number(age)), sex });
    const found = Object.fromEntries((await getMyTargets(undefined, TODAY))!.targets.map((row) => [row.nutrient, [row.amount, row.ear]]));
    expect(found).toMatchObject(figures);
  });
  it('knows what each upper limit covers', async () => {
    await setNutritionProfile({ dateOfBirth: bornAt(35), sex: 'female' });
    const limits = Object.fromEntries((await getMyTargets(undefined, TODAY))!.targets.map((row) => [row.nutrient, row.limit === null ? null : [row.limit, row.limitKind, row.limitCovers]]));
    expect(limits).toEqual({
      magnesium: [350, 'upper_level', 'supplements'], vitamin_a: [3000, 'upper_level', 'retinol'], folate: [1000, 'upper_level', 'folic_acid'], niacin: [35, 'upper_level', 'nicotinic_acid'],
      vitamin_c: [1000, 'prudent', 'total'], sodium: [2000, 'reduce', 'total'], long_omega3: [3, 'upper_level', 'total'],
      ...Object.fromEntries(Object.entries({ calcium: 2500, iron: 45, zinc: 40, selenium: 330, iodine: 600, vitamin_b6: 14, vitamin_d: 80, vitamin_e: 300 }).map(([key, limit]) => [key, [limit, 'upper_level', 'total']])),
      protein: null, fibre: null, ala: null, potassium: null, vitamin_k: null, thiamin: null, riboflavin: null, vitamin_b12: null,
    });
  });
});

describe('choosing yours', () => {
  it('counts whole years', () => {
    expect([ageOn('1990-12-25', TODAY), ageOn('1990-12-26', TODAY), ageOn('2004-02-29', '2027-02-28'), ageOn('2004-02-29', '2027-03-01')]).toEqual([36, 35, 22, 23]);
  });
  it('changes group on the right birthday, which differs between nutrients', async () => {
    const at = async (age: number) => { await setNutritionProfile({ dateOfBirth: bornAt(age), sex: 'female' }); return Object.fromEntries((await getMyTargets(undefined, TODAY))!.targets.map((row) => [row.nutrient, row.amount])); };
    // The 2026 vitamin B6 groups change at 50. Iron still changes at 51.
    expect([await at(49), await at(50), await at(51)].map((row) => [row.vitamin_b6, row.iron])).toEqual([[1.3, 18], [1.5, 18], [1.5, 8]]);
  });
  it('gives nothing until age and sex are set', async () => {
    expect([await getNutritionProfile(), await getMyTargets()]).toEqual([null, null]);
  });
  it('uses your own protein target and keeps the official one beside it', async () => {
    expect(await setNutritionProfile({ dateOfBirth: bornAt(35), sex: 'male', proteinTarget: 140 })).toMatchObject({ before: null, after: { proteinTarget: 140 } });
    const { targets } = (await getMyTargets(undefined, TODAY))!;
    expect(targets.find((row) => row.nutrient === 'protein')).toMatchObject({ yours: 140, amount: 64, ear: 52 });
    expect(targets.filter((row) => row.yours !== null)).toHaveLength(1);
    expect(await setNutritionProfile({ dateOfBirth: bornAt(35), sex: 'male' })).toMatchObject({ before: { proteinTarget: 140 }, after: { proteinTarget: null } });
  });
  it('refuses ages without adult targets, and odd values', async () => {
    const thisYear = Number(todayInNz().slice(0, 4));
    for (const dateOfBirth of [`${thisYear - 10}-01-01`, `${thisYear + 1}-01-01`, '1800-01-01']) await expect(setNutritionProfile({ dateOfBirth, sex: 'male' })).rejects.toThrow('ages 19 to 120');
    await expect(setNutritionProfile({ dateOfBirth: '1990-02-31', sex: 'male' })).rejects.toThrow('date of birth');
    await expect(setNutritionProfile({ dateOfBirth: bornAt(35), sex: 'male', proteinTarget: 5 })).rejects.toThrow('20 to 400');
    expect(await getNutritionProfile()).toBeNull();
  });
});

it('says plainly what a limit covers', () => {
  expect(describeLimit({ limit: 350, limitKind: 'upper_level', limitCovers: 'supplements', unit: 'mg' })).toBe('Upper limit 350 mg from supplements only, not food');
  expect(describeLimit({ limit: null, limitKind: null, limitCovers: null, unit: 'mg' })).toBe('');
});
