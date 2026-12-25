import { describe, expect, it } from 'vitest';
import { COLOURS } from '../src/domain/constants';
import { matchKey, toNzName } from '../src/domain/ingredient-names';
import { formatAmount, scaleQuantity, toMetric } from '../src/domain/units';
import { safePath } from '../src/lib/safe-path';

describe('scaling', () => {
  it('scales from what the recipe makes to the portions you want', () => {
    expect(scaleQuantity(900, 8, 4)).toBe(450);
    expect(scaleQuantity(300, 3, 4)).toBe(400);
    expect(scaleQuantity(2, 4, 4)).toBe(2);
  });
  it('leaves "to taste" alone and refuses nonsense', () => {
    expect(scaleQuantity(null, 4, 8)).toBeNull();
    expect(() => scaleQuantity(1, 0, 4)).toThrow(RangeError);
    expect(() => scaleQuantity(1, 4, 0)).toThrow(RangeError);
  });
});

describe('metric units', () => {
  it.each([
    [2, 'lb', 907.2, 'g'], [1, 'cup', 250, 'ml'], [1.5, 'kg', 1500, 'g'], [2, 'tbsp', 2, 'tbsp'], [3, null, 3, null], [null, 'cup', null, 'ml'],
  ] as const)('stores %s %s as %s %s', (quantity, unit, expected, metric) => {
    expect(toMetric(quantity, unit)).toEqual({ quantity: expected, unit: metric });
  });
  it.each([
    [907.2, 'g', '905 g'], [1500, 'g', '1.5 kg'], [999, 'g', '1 kg'], [12.4, 'ml', '12 mL'], [2000, 'ml', '2 L'],
    [0.5, 'tsp', '½ tsp'], [1.333, 'tbsp', '1⅓ tbsp'], [0.98, 'tsp', '1 tsp'], [1.97, null, '2'], [0.02, 'tsp', '⅛ tsp'],
    [2, 'clove', '2 cloves'], [1, 'can', '1 can'], [2, 'bunch', '2 bunches'], [0.5, 'bunch', '½ bunch'], [null, null, ''],
  ] as const)('shows %s %s as "%s"', (quantity, unit, text) => expect(formatAmount({ quantity, unit })).toBe(text));
});

describe('NZ ingredient names', () => {
  it.each([
    ['cilantro', 'Coriander'], ['Scallions', 'Spring onion'], ['red bell peppers', 'Red capsicum'], ['ground beef', 'Beef mince'],
    ['Zucchini', 'Courgette'], ['chicken  thighs', 'Chicken thighs'],
  ])('%s becomes %s', (from, to) => expect(toNzName(from)).toBe(to));
  it('matches plurals without mangling other words', () => {
    expect(matchKey('Tomatoes')).toBe(matchKey('tomato'));
    expect(matchKey('Berries')).toBe(matchKey('berry'));
    expect(matchKey('Lemongrass')).toBe('lemongrass');
    expect(matchKey('Rice')).not.toBe(matchKey('Rice vinegar'));
  });
});

describe('dish colours', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  it.each(Object.entries(COLOURS))('%s text is readable', (_, { bg, ink }) => {
    const [light, dark] = [luminance(bg), luminance(ink)].sort((a, b) => b - a);
    expect((light! + 0.05) / (dark! + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});

it('only returns to pages on this site after sign-in', () => {
  expect(safePath('/recipes/1?portions=6')).toBe('/recipes/1?portions=6');
  for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', '/.//evil.example', '/sign-in', undefined, ['/']]) expect(safePath(bad)).toBe('/');
});
