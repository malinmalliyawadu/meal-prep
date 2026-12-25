import { describe, expect, it } from 'vitest';
import { suggestFoods, isWater, saysOptional, type Candidate } from '../src/domain/food-match';
import { formWarning, packSize, usuallyWeighedAs, weigh, type AmountToWeigh, type OwnWeight, type WeightFood } from '../src/domain/food-weight';

// Made-up foods and weights.
const food = (name: string, measures: [string, number | null, number?][] = [], more: Partial<WeightFood> = {}): WeightFood => ({
  source: 'nzfcd', sourceFoodId: 'T1', name, foodGroup: 'Vegetables and pulses', ediblePercent: 100, measures: measures.map(([label, grams, density]) => ({ label, grams, density: density ?? null })), ...more,
});
const usda = (name: string, measures: [string, number | null][]) => food(name, measures, { source: 'usda_sr', sourceFoodId: 'U1' });
const line = (quantity: number | null, unit: AmountToWeigh['unit'], note = '', originalText: string | null = null): AmountToWeigh => ({ quantity, unit, note, originalText });
const grams = (amount: AmountToWeigh, main: WeightFood, extra: WeightFood | null = null, own: OwnWeight[] = [], as: 'bought' | 'ready' = 'ready') => {
  const { from, ...result } = weigh(amount, main, extra, own, as);
  expect(from).not.toBe('');
  return result;
};

describe('turning amounts into grams', () => {
  const soup = food('Sauce, test', [['1 tablespoon (15 mL)', 18]]);
  it('uses the weight of the same spoon or cup, in NZ sizes', () => {
    expect(grams(line(2, 'tbsp'), soup)).toEqual({ grams: 36, guess: false });
    expect(grams(line(1, 'tsp'), soup).grams).toBeCloseTo(6);
    expect(grams(line(250, 'ml'), soup).grams).toBeCloseTo(300);
  });
  it('reads US cups as US cups', () => {
    expect(grams(line(250, 'ml'), food('Leaf'), usda('Leaf', [['0.5 cup, chopped', 118.294]])).grams).toBeCloseTo(250);
  });
  it('picks the cup that matches how it is cut', () => {
    const carrot = food('Carrot, raw', [['1 cup (250 mL) grated', 100], ['1 cup (250 mL) sliced', 125]]);
    expect(grams(line(250, 'ml', 'grated'), carrot).grams).toBeCloseTo(100);
    expect(grams(line(250, 'ml', 'finely sliced'), carrot).grams).toBeCloseTo(125);
  });
  it('uses density alone only for things that pour', () => {
    expect(grams(line(100, 'ml'), food('Milk', [['1 bottle', null, 1.03]], { foodGroup: 'Dairy' })).grams).toBeCloseTo(103);
    expect(grams(line(100, 'ml'), food('Kūmara', [['1 kūmara', 200, 1.03]]))).toEqual({ grams: null, reason: 'no_weight' });
  });
  it('finds the weight of a whole one, and never uses a slice or a spear as one', () => {
    const onion = food('Onion, raw', [['1 slice', 10], ['1 onion', 170]]);
    const other = usda('Onions, raw', [['1 small', 70], ['1 large', 150]]);
    expect(grams(line(2, null), onion, other).grams).toBe(340);
    expect(grams(line(1, null, 'small'), onion, other).grams).toBe(70);
    expect(grams(line(1, null, 'large'), onion, other).grams).toBe(170); // never lighter than the usual one
    expect(grams(line(1, null), food('Tomato', [['5 fruits', 60]])).grams).toBe(12);
    expect(grams(line(1, null), food('Broccoli, raw', [['1 spear', 31], ['1 stalk', 151]]))).toEqual({ grams: null, reason: 'no_weight' });
  });
  it('does not weigh juice as whole fruit', () => {
    const juice = food('Lime, juice', [['1 teaspoon (5 mL)', 5]]);
    expect(grams(line(1, null), juice, usda('Limes, raw', [['1 fruit', 67]]))).toEqual({ grams: null, reason: 'no_weight' });
    expect(grams(line(1, null), juice, usda('Lime juice, raw', [['1 lime yields', 44]])).grams).toBe(44);
  });
  it('counts cloves, slices and part packs', () => {
    expect(grams(line(3, 'clove'), food('Garlic', [['1 clove', 3]])).grams).toBe(9);
    expect(grams(line(3, 'sprig'), food('Herb'), usda('Herb', [['10 sprigs', 20]])).grams).toBe(6);
  });
  it('uses the size on a can, or says it guessed, and drains it when the food is drained', () => {
    const beans = food('Bean, canned, drained', [], { ediblePercent: 60 });
    expect(grams(line(2, 'can', '400 g'), beans)).toEqual({ grams: 480, guess: false });
    expect(grams(line(1, 'can'), beans)).toEqual({ grams: 240, guess: true });
    expect(grams(line(1, 'can', '', '1 (14 oz) can beans'), beans).grams).toBeCloseTo(14 * 28.3495 * 0.6);
    expect(grams(line(1, 'can'), food('Tomato, canned, undrained', [], { ediblePercent: 100 })).grams).toBe(400);
    expect(grams(line(1, 'can'), food('Bean, dry, raw'))).toEqual({ grams: null, reason: 'wrong_form' });
  });
  it('flags a pinch or a handful as a guess unless there is a weight for it', () => {
    expect(grams(line(1, 'pinch'), food('Salt', [['1 pinch fine', 0.3]]))).toEqual({ grams: 0.3, guess: false });
    expect(grams(line(1, 'pinch'), food('Spice', [['1 teaspoon (5 mL)', 2]]))).toMatchObject({ guess: true });
    expect(grams(line(1, 'handful'), food('Leaf', [['1 cup (250 mL)', 40]]))).toEqual({ grams: 20, guess: true });
  });
  it('takes off peel and bone only when grams are the bought weight', () => {
    const potato = food('Potato, raw', [], { ediblePercent: 80 });
    expect(grams(line(500, 'g'), potato, null, [], 'bought').grams).toBe(400);
    expect(grams(line(500, 'g'), potato).grams).toBe(500);
    expect(usuallyWeighedAs(potato)).toBe('bought');
    expect(usuallyWeighedAs({ ...potato, name: 'Bean, canned, drained' })).toBe('ready');
    expect(usuallyWeighedAs({ ...potato, foodGroup: 'Meat' })).toBe('ready');
  });
  it('puts your own weight first', () => {
    const own: OwnWeight[] = [{ unit: 'each', grams: 90, guess: true }, { unit: 'can', grams: 230, guess: false }];
    expect(grams(line(2, null), food('Onion', [['1 onion', 170]]), null, own)).toEqual({ grams: 180, guess: true });
    expect(grams(line(1, 'can'), food('Bean, canned, drained'), null, own)).toEqual({ grams: 230, guess: false });
  });
  it('says so when there is no amount or no weight, never zero', () => {
    expect(grams(line(null, null), food('Salt'))).toEqual({ grams: null, reason: 'no_amount' });
    expect(grams(line(1, 'bunch'), food('Herb'))).toEqual({ grams: null, reason: 'no_weight' });
  });
});

it('reads pack sizes', () => {
  expect(packSize('2 x 400 g cans')).toEqual({ size: 400, unit: 'g' });
  expect(packSize('1 can (400 ml)')).toEqual({ size: 400, unit: 'ml' });
  expect(packSize('1.5kg pack')).toEqual({ size: 1500, unit: 'g' });
  expect(packSize('1 can, drained')).toBeNull();
});
it('warns when the recipe and the food differ on raw or cooked', () => {
  expect(formWarning('Cooked rice', '', 'Rice, white, raw, dry')).toContain('raw or dry');
  expect(formWarning('Raw prawns', '', 'Prawn, flesh, cooked')).toContain('cooked');
  expect(formWarning('Rice', '', 'Rice, white, raw')).toBeNull();
});
it('spots water and optional ingredients', () => {
  expect(['Water', 'cold water', 'Ice'].map(isWater)).toEqual([true, true, true]);
  expect(isWater('Coconut water')).toBe(false);
  expect([saysOptional('Chilli', 'optional'), saysOptional('Optional, to serve'), saysOptional('Onion', null)]).toEqual([true, true, false]);
});

describe('suggesting foods', () => {
  const of = (...names: string[]): Candidate[] => names.map((name) => ({ id: name, name, otherNames: '', foodGroup: 'Test' }));
  const best = (ingredient: string, names: string[], canned = false) => { const [first] = suggestFoods(ingredient, of(...names), { canned }); return first && [first.food.name, first.confidence]; };
  it('prefers the raw food, and does not take a sauce for the ingredient', () => {
    expect(best('Leeks', ['Leek, boiled', 'Leek, raw', 'Soup, leek'])).toEqual(['Leek, raw', 'high']);
    expect(best('Mint', ['Sauce, mint'])).toEqual(['Sauce, mint', 'low']);
    expect(best('Oyster sauce', ['Oyster, raw', 'Sauce, chocolate'])).toBeUndefined();
  });
  it('keeps colours, cooked and canned apart', () => {
    expect(best('Green capsicum', ['Capsicum, raw, red', 'Capsicum, raw, green'])?.[0]).toBe('Capsicum, raw, green');
    expect(best('Cooked rice', ['Rice, white, raw, dry', 'Rice, white, cooked in unsalted water'])?.[0]).toBe('Rice, white, cooked in unsalted water');
    const tomatoes = ['Tomato, red, medium, raw', 'Tomato, in tomato juice, plain, canned, undrained, salt added'];
    expect(best('Tomatoes', tomatoes)?.[0]).toBe(tomatoes[0]);
    expect(best('Tomatoes', tomatoes, true)?.[0]).toBe(tomatoes[1]);
  });
  it('never calls a stand-in a likely match', () => {
    expect(best('Smoked paprika', ['Spice, paprika'])).toEqual(['Spice, paprika', 'medium']);
    expect(best('Fresh thyme', ['Herb, thyme, dried'])?.[1]).not.toBe('high');
  });
  it('finds nothing when nothing fits', () => expect(best('Gochujang', ['Rice, raw', 'Sauce, soy'])).toBeUndefined());
});
