import type { Nutrient, ValueKind } from './nutrients';

/** What a page lists. Most are one nutrient. Long-chain omega-3s are added together, because their official target covers all three. */
export const NUTRITION_ROWS = {
  energy: { label: 'Energy', unit: 'kJ', group: 'main', parts: ['energy'] },
  protein: { label: 'Protein', unit: 'g', group: 'main', parts: ['protein'] },
  carbohydrate: { label: 'Carbohydrate', unit: 'g', group: 'main', parts: ['carbohydrate'] },
  fibre: { label: 'Fibre', unit: 'g', group: 'main', parts: ['fibre'] },
  sugars: { label: 'Sugars', unit: 'g', group: 'main', parts: ['sugars'] },
  fat: { label: 'Fat', unit: 'g', group: 'main', parts: ['fat'] },
  saturated_fat: { label: 'Saturated fat', unit: 'g', group: 'main', parts: ['saturated_fat'] },
  ala: { label: 'Omega-3 ALA', unit: 'g', group: 'main', parts: ['ala'] },
  long_omega3: { label: 'Omega-3 EPA, DPA and DHA', unit: 'g', group: 'main', parts: ['epa', 'dpa', 'dha'] },
  calcium: { label: 'Calcium', unit: 'mg', group: 'minerals', parts: ['calcium'] },
  iron: { label: 'Iron', unit: 'mg', group: 'minerals', parts: ['iron'] },
  magnesium: { label: 'Magnesium', unit: 'mg', group: 'minerals', parts: ['magnesium'] },
  zinc: { label: 'Zinc', unit: 'mg', group: 'minerals', parts: ['zinc'] },
  potassium: { label: 'Potassium', unit: 'mg', group: 'minerals', parts: ['potassium'] },
  sodium: { label: 'Sodium', unit: 'mg', group: 'minerals', parts: ['sodium'] },
  selenium: { label: 'Selenium', unit: 'µg', group: 'minerals', parts: ['selenium'] },
  iodine: { label: 'Iodine', unit: 'µg', group: 'minerals', parts: ['iodine'] },
  vitamin_a: { label: 'Vitamin A', unit: 'µg', group: 'vitamins', parts: ['vitamin_a'] },
  vitamin_c: { label: 'Vitamin C', unit: 'mg', group: 'vitamins', parts: ['vitamin_c'] },
  vitamin_d: { label: 'Vitamin D', unit: 'µg', group: 'vitamins', parts: ['vitamin_d'] },
  vitamin_e: { label: 'Vitamin E', unit: 'mg', group: 'vitamins', parts: ['vitamin_e'] },
  vitamin_k: { label: 'Vitamin K', unit: 'µg', group: 'vitamins', parts: ['vitamin_k'] },
  thiamin: { label: 'Vitamin B1', unit: 'mg', group: 'vitamins', parts: ['thiamin'] },
  riboflavin: { label: 'Vitamin B2', unit: 'mg', group: 'vitamins', parts: ['riboflavin'] },
  niacin: { label: 'Vitamin B3', unit: 'mg', group: 'vitamins', parts: ['niacin'] },
  vitamin_b6: { label: 'Vitamin B6', unit: 'mg', group: 'vitamins', parts: ['vitamin_b6'] },
  vitamin_b12: { label: 'Vitamin B12', unit: 'µg', group: 'vitamins', parts: ['vitamin_b12'] },
  folate: { label: 'Folate', unit: 'µg', group: 'vitamins', parts: ['folate'] },
} as const satisfies Record<string, { label: string; unit: string; group: 'main' | 'minerals' | 'vitamins'; parts: readonly Nutrient[] }>;
export type NutritionRow = keyof typeof NUTRITION_ROWS;
export const NUTRITION_KEYS = Object.keys(NUTRITION_ROWS) as [NutritionRow, ...NutritionRow[]];

/** Below this share of matched ingredients, a figure is "not enough data". */
export const ENOUGH = 0.8;

/** Per 100 g of the food, with the share left after cooking. */
export type LineValue = { amount: number; kind: ValueKind; kept: number };
export type NutritionLine = {
  id: string; name: string;
  /** False for water, things you left out, and optional things that are switched off. */
  matters: boolean;
  /** True once the food is confirmed and the weight is known. */
  counted: boolean;
  /** Grams eaten from the whole batch, when known. Also given for foods you have not confirmed. */
  grams: number | null;
  /** Of the confirmed food. Only nutrients the source has a value for. */
  values: Partial<Record<Nutrient, LineValue>>;
};
/** How much of the recipe any figure can be based on. Rows only repeat their coverage when it is lower. */
export const bestCoverage = (nutrients: NutrientTotal[]) => Math.max(0, ...nutrients.map(({ coverage }) => coverage));

export type NutrientTotal = {
  key: NutritionRow; label: string; unit: string; group: 'main' | 'minerals' | 'vitamins';
  /** Per portion, from the ingredients that are counted. Empty when none of them has a value. */
  amount: number | null;
  /** 0 to 1. The lower of the share by weight and the share by number of ingredients. */
  coverage: number;
  enough: boolean;
  /** An ingredient whose missing amount matters too much to give a figure, such as salt for sodium. */
  unmeasured: string | null;
  /** The source calculated some of this with a value missing. */
  mayBeHigher: boolean;
  /** Largest first. "share" is of the counted amount. */
  contributors: { id: string; name: string; amount: number; share: number }[];
};

const SALT = /\bsalt\b/i;
const SALTY = /\b(?:salt|stock|bouillon|broth|soy sauce|tamari|fish sauce|miso)\b/i;
const SALT_FREE = /\b(?:no|without)\b.*\bsalt\b/i;
const usable = (value: LineValue | undefined): value is LineValue => value !== undefined && value.kind !== 'uncertain';

/** Adds up a batch and divides it into portions. A missing value is never treated as zero: it lowers the coverage instead. */
export function addUp(lines: NutritionLine[], portions: number, unmeasuredSalt: string[] = []): NutrientTotal[] {
  const matters = lines.filter((line) => line.matters);
  const weightOf = (list: NutritionLine[]) => list.reduce((sum, line) => sum + (line.grams ?? 0), 0);
  const allGrams = weightOf(matters);
  return NUTRITION_KEYS.map((key) => {
    const { label, unit, group, parts } = NUTRITION_ROWS[key];
    const covered = matters.flatMap((line) => {
      const values = (parts as readonly Nutrient[]).map((part) => line.values[part]);
      if (!values.every(usable)) return [];
      // None of something is none of it at any weight: unmeasured salt adds no protein.
      if (!(line.counted && line.grams !== null) && values.some((value) => value.amount !== 0)) return [];
      return [{ line, partial: values.some((value) => value.kind === 'partial'), amount: values.reduce((sum, value) => sum + (value.amount * value.kept * (line.grams ?? 0)) / 100, 0) / portions }];
    });
    const byWeight = allGrams ? weightOf(covered.map(({ line }) => line)) / allGrams : 0;
    const coverage = matters.length ? Math.min(byWeight, covered.length / matters.length) : 0;
    const total = covered.reduce((sum, { amount }) => sum + amount, 0);
    const unmeasured = key === 'sodium' ? unmeasuredSalt[0] : key === 'iodine' ? unmeasuredSalt.find((name) => SALT.test(name)) : undefined;
    return {
      key, label, unit, group, amount: covered.length ? total : null, coverage, unmeasured: unmeasured ?? null,
      // Rounding errors must not turn exactly 80% into 79.99%.
      enough: covered.length > 0 && coverage >= ENOUGH - 1e-9 && !unmeasured, mayBeHigher: covered.some(({ partial }) => partial),
      contributors: covered.filter(({ amount }) => amount > 0).map(({ line, amount }) => ({ id: line.id, name: line.name, amount, share: amount / total })).sort((a, b) => b.amount - a.amount),
    };
  });
}
/** The known part of one nutrient. Foods with no value add nothing, so the true amount may be higher. */
export const knownAmount = (lines: NutritionLine[], nutrient: Nutrient) => lines.reduce((sum, { matters, counted, grams, values }) => {
  const value = values[nutrient];
  return matters && counted && usable(value) ? sum + (value.amount * value.kept * (grams ?? 0)) / 100 : sum;
}, 0);
export const isSalty = (name: string) => SALTY.test(name) && !SALT_FREE.test(name);
