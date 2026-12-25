import { UNITS, type Unit } from './constants';
import { wordsOf } from './food-match';
import type { FoodSource } from './nutrients';

/** "each" is a plain count, such as "2 onions". */
export const WEIGHT_UNITS = ['each', ...UNITS.filter((unit) => unit !== 'g')] as ['each', ...Exclude<Unit, 'g'>[]];
export type WeightUnit = (typeof WEIGHT_UNITS)[number];
/** Whether a weight in grams is what you buy, or only the part you eat. */
export const WEIGHED_AS = ['bought', 'ready'] as const;
export type WeighedAs = (typeof WEIGHED_AS)[number];

export type Measure = { label: string; grams: number | null; density: number | null };
export type WeightFood = { source: FoodSource; sourceFoodId: string; name: string; foodGroup: string; ediblePercent: number | null; measures: Measure[] };
export type OwnWeight = { unit: WeightUnit; grams: number; guess: boolean };
export type AmountToWeigh = { quantity: number | null; unit: Unit | null; note: string; originalText: string | null };
export type WeighedAmount =
  /** "from" says where the weight came from. A guess is used, but always shown as one. */
  | { grams: number; guess: boolean; from: string }
  | { grams: null; reason: 'no_amount' | 'no_weight' | 'wrong_form'; from: string };

/** NZ spoons and cups, as recipes here are saved. */
const VOLUME: Partial<Record<Unit, number>> = { ml: 1, tsp: 5, tbsp: 15 };
/** US cups and spoons, which USDA weights are for. */
const US_VOLUME: [RegExp, number][] = [[/\bcups?\b/i, 236.588], [/\b(?:tbsp|tablespoons?)\b/i, 14.787], [/\b(?:tsp|teaspoons?)\b/i, 4.929], [/\bfl oz\b/i, 29.574]];
const STANDARD_CAN = 400;
const PINCH_ML = 5 / 16;
const HANDFUL_ML = 125;
const POURS = new Set(['Sauces', 'Drinks', 'Alcoholic drinks', 'Dairy', 'Fats and oils', 'Soups']);
const NOT_WHOLE = /\b(?:cups?|tbsp|tablespoons?|tsp|teaspoons?|m[lL]|slices?|strips?|wedges?|rings?|servings?|pieces?|cubes?|cloves?|sprigs?|oz|lb|cans?|pack(?:et|age)s?|serve|bunch(?:es)?|glass|bottle|block|pinch|dash|inch|quart|pint|sticks?|pat|chips|container|spears?|flowerets?|florets?)\b/i;
const STYLES = ['chopped', 'sliced', 'grated', 'diced', 'shredded', 'ground', 'whole', 'mashed', 'whipped', 'cubed', 'minced', 'packed', 'coarse', 'fine', 'melted'];
const UNUSUAL = /\b(?:mashed|whipped|soften|cooked|coarse|pureed)\b/i;

const round = (value: number) => (value >= 100 ? Math.round(value) : Math.round(value * 100) / 100);
const cite = (food: WeightFood) => `${food.source === 'nzfcd' ? 'FOODfiles' : 'USDA'} ${food.sourceFoodId}`;
/** "5 leaves" and "1/4 block" are not one of something. */
const countIn = (label: string) => { const [, top, bottom] = /^(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+))?/.exec(label) ?? []; return top ? Number(top) / Number(bottom ?? 1) : 1; };
const describe = ({ label, grams }: Measure) => `${label} = ${round(grams!)} g`;
const known = (food: WeightFood) => food.measures.filter((measure) => measure.grams !== null && measure.grams > 0);

/** What is eaten of a food weighed in grams. Peel and cores count for fruit and veg. Meat is usually bought ready to cook. */
export function usuallyWeighedAs(food: Pick<WeightFood, 'foodGroup' | 'name' | 'ediblePercent'>): WeighedAs {
  return (food.ediblePercent ?? 100) < 100 && (food.foodGroup === 'Vegetables and pulses' || food.foodGroup === 'Fruit') && !/\b(?:canned|juice)\b/i.test(food.name) ? 'bought' : 'ready';
}

/** The size on a can or packet, from "1 (14 oz) can" or "2 x 400 g cans". */
export function packSize(text: string): { size: number; unit: 'g' | 'ml' } | null {
  const found = /(\d+(?:\.\d+)?)[ -]?(kg|g|grams?|ml|l|oz|ounces?)\b/i.exec(text);
  if (!found) return null;
  const unit = found[2]!.toLowerCase();
  const factor = unit === 'kg' || unit === 'l' ? 1000 : unit.startsWith('o') ? 28.3495 : 1;
  const size = Number(found[1]) * factor;
  return size > 0 ? { size, unit: unit === 'ml' || unit === 'l' ? 'ml' : 'g' } : null;
}

function gramsPerMl(foods: WeightFood[], unit: Unit, words: string) {
  for (const food of foods) {
    const options = known(food).flatMap((measure) => {
      const metric = /(\d+(?:\.\d+)?)\s*mL/i.exec(measure.label);
      const us = food.source === 'usda_sr' ? US_VOLUME.find(([pattern]) => pattern.test(measure.label)) : undefined;
      const ml = metric ? Number(metric[1]) : us ? us[1] * countIn(measure.label) : 0;
      const density = ml ? measure.grams! / ml : 0;
      if (density < 0.01 || density > 3) return [];
      const styles = STYLES.filter((style) => new RegExp(`\\b${style}`, 'i').test(measure.label));
      const same = unit === 'tsp' ? /\b(?:tsp|teaspoons?)\b/i : unit === 'tbsp' ? /\b(?:tbsp|tablespoons?)\b/i : /\bcups?\b|^\d+ mL/i;
      const score = styles.filter((style) => new RegExp(`\\b${style}\\b`, 'i').test(words)).length * 4 + (same.test(measure.label) ? 2 : 0) - (UNUSUAL.test(measure.label) ? 3 : 0) + (styles.includes('chopped') ? 0.5 : 0);
      return [{ density, score, from: `${describe(measure)}, ${cite(food)}` }];
    });
    if (options.length) return options.reduce((best, option) => (option.score > best.score ? option : best));
    // Only for things that pour: a solid piece is denser than a cup of pieces.
    const density = POURS.has(food.foodGroup) ? food.measures.find((measure) => measure.density)?.density : undefined;
    if (density) return { density, from: `${density} g per mL, ${cite(food)}` };
  }
  return null;
}

function oneWhole(foods: WeightFood[], words: string) {
  const wholes = foods.flatMap((food) => known(food).filter(({ label }) => {
    const plain = label.replace(/\(.*?\)/g, '');
    return !NOT_WHOLE.test(plain) && (!/\bstalk\b/i.test(plain) || /celery|rhubarb/i.test(food.name));
  }).map((measure) => ({ food, measure, grams: measure.grams! / countIn(measure.label) })));
  const [first] = wholes;
  if (!first) return null;
  const has = (word: string, list = wholes) => list.find(({ measure }) => new RegExp(`\\b${word}\\b`, 'i').test(measure.label));
  // NZ's usual egg is a size 7.
  const usual = has('size 7') ?? has('medium', wholes.filter(({ food }) => food === first.food)) ?? first;
  const size = /\bsize \d\b/i.exec(words)?.[0] ?? /\b(?:small|large)\b/i.exec(words)?.[0].toLowerCase();
  const sized = size ? has(size) : undefined;
  // The two databases size things differently. A "large" one is never lighter than the usual one.
  const fits = sized && !(size === 'large' && sized.grams < usual.grams) && !(size === 'small' && sized.grams > usual.grams);
  const found = fits ? sized : usual;
  return { grams: found.grams, from: `${describe(found.measure)}, ${cite(found.food)}` };
}

/** Turns an amount in a recipe into grams of the matched food. The second food only lends its weights. */
export function weigh(line: AmountToWeigh, food: WeightFood, extra: WeightFood | null, own: OwnWeight[], weighedAs: WeighedAs): WeighedAmount {
  const { quantity, unit } = line;
  if (quantity === null) return { grams: null, reason: 'no_amount', from: 'No amount given' };
  const words = `${line.note} ${line.originalText ?? ''}`;
  const share = (food.ediblePercent ?? 100) / 100;
  if (unit === 'g') {
    const eaten = weighedAs === 'bought' ? share : 1;
    return { grams: quantity * eaten, guess: false, from: eaten < 1 ? `${food.ediblePercent}% of the bought weight is edible, ${cite(food)}` : 'Weighed in the recipe' };
  }
  const mine = own.find((weight) => weight.unit === (unit ?? 'each'));
  if (mine) return { grams: quantity * mine.grams, guess: mine.guess, from: mine.guess ? 'Your guess' : 'Your weight' };

  const isCanned = /\b(?:canned|undrained|drained)\b/i.test(food.name);
  if (unit === 'can' && !isCanned && /\b(?:dry|dried|raw)\b/i.test(food.name)) return { grams: null, reason: 'wrong_form', from: 'The recipe uses a can, but this food is raw or dry' };
  // A juice, an oil or a powder has no "one whole".
  const lenders = [food, ...(extra ? [extra] : [])].filter((lender) => lender === food || /\bjuice\b/i.test(food.name) === /\bjuice\b/i.test(lender.name));

  if (unit && VOLUME[unit]) {
    const found = gramsPerMl(lenders, unit, words);
    return found ? { grams: quantity * VOLUME[unit] * found.density, guess: false, from: found.from } : noWeight(unit);
  }
  if (unit === null) {
    const found = oneWhole(lenders, words);
    return found ? { grams: quantity * found.grams, guess: false, from: found.from } : noWeight(unit);
  }
  if (unit === 'can' || unit === 'packet') {
    const size = packSize(words);
    if (size || unit === 'can') {
      const { size: amount, unit: sizeUnit } = size ?? { size: STANDARD_CAN, unit: 'g' };
      const density = sizeUnit === 'ml' ? gramsPerMl(lenders, 'ml', words)?.density ?? null : 1;
      if (density === null) return noWeight(unit);
      const drained = unit === 'can' && /\bdrained\b/i.test(food.name) && share < 1;
      return {
        grams: quantity * amount * density * (drained ? share : 1), guess: !size,
        from: `${size ? `${round(amount)} ${sizeUnit === 'ml' ? 'mL' : 'g'} ${unit}` : `Assumes a ${STANDARD_CAN} g can`}${drained ? `, ${food.ediblePercent}% left when drained, ${cite(food)}` : ''}`,
      };
    }
  }
  for (const lender of lenders) {
    const found = known(lender).find((measure) => new RegExp(`\\b${unit}(?:e?s)?\\b`, 'i').test(measure.label.replace(/\(.*?\)/g, '')) && !/\bcups?\b/i.test(measure.label));
    if (found) return { grams: (quantity * found.grams!) / countIn(found.label), guess: false, from: `${describe(found)}, ${cite(lender)}` };
  }
  if (unit === 'pinch' || unit === 'handful') {
    const found = gramsPerMl(lenders, unit === 'pinch' ? 'tsp' : 'ml', words);
    if (found) return { grams: quantity * (unit === 'pinch' ? PINCH_ML : HANDFUL_ML) * found.density, guess: true, from: `Assumes a ${unit} is ${unit === 'pinch' ? '1/16 tsp' : '½ cup'}. ${found.from}` };
  }
  return noWeight(unit);
}

const noWeight = (unit: Unit | null): WeighedAmount => ({ grams: null, reason: 'no_weight', from: unit ? `No weight for one ${unit === 'ml' ? 'mL' : unit}` : 'No weight for one' });

/** "Cooked" in the recipe but raw in the database, or the other way round, changes the numbers a lot. */
export function formWarning(ingredient: string, note: string, foodName: string): string | null {
  const said = new Set(wordsOf(`${ingredient} ${note}`));
  const food = new Set(wordsOf(foodName));
  const cookedFood = ['cooked', 'boiled', 'roasted', 'baked', 'fried', 'steamed', 'simmered', 'grilled', 'stewed'].some((word) => food.has(word));
  if ((said.has('cooked') || said.has('leftover')) && !said.has('raw') && !cookedFood && (food.has('raw') || food.has('dry'))) return 'The recipe says cooked. This food is raw or dry.';
  if ((said.has('raw') || said.has('dry')) && !said.has('cooked') && cookedFood) return 'The recipe says raw or dry. This food is cooked.';
  return null;
}
