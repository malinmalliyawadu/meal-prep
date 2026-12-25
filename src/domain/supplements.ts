import { NUTRIENTS, type Nutrient } from './nutrients';
import { NUTRITION_KEYS, NUTRITION_ROWS, type NutritionRow } from './nutrition';
import type { DailyTarget, LimitCovers, LimitKind } from './targets';

/** What a supplement can add. Retinol and folic acid are forms of vitamin A and folate here. */
export const SUPPLEMENT_NUTRIENTS = [
  'calcium', 'iron', 'magnesium', 'zinc', 'potassium', 'sodium', 'selenium', 'iodine', 'vitamin_a', 'vitamin_c', 'vitamin_d', 'vitamin_e', 'vitamin_k',
  'thiamin', 'riboflavin', 'niacin', 'vitamin_b6', 'vitamin_b12', 'folate', 'ala', 'epa', 'dpa', 'dha', 'protein', 'fibre',
] as const satisfies readonly Nutrient[];
export type SupplementNutrient = (typeof SUPPLEMENT_NUTRIENTS)[number];
export const DOSE_UNITS = ['g', 'mg', 'µg', 'IU'] as const;
export type DoseUnit = (typeof DOSE_UNITS)[number];

const PAGES = 'https://www.eatforhealth.gov.au/nutrient-reference-values/nutrients';
/**
 * The form changes how much counts towards a target, or whether a limit applies. "counts" is copied from the nutrient's page
 * in the Nutrient Reference Values, read on 25 December 2026. Folic acid uses the figure for taking it with food.
 */
export const DOSE_FORMS = {
  retinol: { nutrient: 'vitamin_a', label: 'Retinol', counts: 1 },
  beta_carotene: { nutrient: 'vitamin_a', label: 'Beta-carotene', counts: 1 / 6 },
  folic_acid: { nutrient: 'folate', label: 'Folic acid', counts: 1 / 0.6 },
  other_folate: { nutrient: 'folate', label: 'Another folate, such as methylfolate', counts: 1 },
  nicotinamide: { nutrient: 'niacin', label: 'Nicotinamide', counts: 1 },
  nicotinic_acid: { nutrient: 'niacin', label: 'Nicotinic acid', counts: 1 },
  d_alpha: { nutrient: 'vitamin_e', label: 'd-alpha-tocopherol', counts: 1 },
  d_alpha_acetate: { nutrient: 'vitamin_e', label: 'd-alpha-tocopherol acetate', counts: 0.91 },
  d_alpha_succinate: { nutrient: 'vitamin_e', label: 'd-alpha-tocopherol succinate', counts: 0.81 },
  dl_alpha: { nutrient: 'vitamin_e', label: 'dl-alpha-tocopherol', counts: 0.74 },
  dl_alpha_acetate: { nutrient: 'vitamin_e', label: 'dl-alpha-tocopherol acetate', counts: 0.67 },
} as const satisfies Record<string, { nutrient: SupplementNutrient; label: string; counts: number }>;
export type DoseForm = keyof typeof DOSE_FORMS;
export const DOSE_FORM_KEYS = Object.keys(DOSE_FORMS) as [DoseForm, ...DoseForm[]];
/** Empty for a nutrient where the form makes no difference here. */
export const formsOf = (nutrient: SupplementNutrient) => DOSE_FORM_KEYS.filter((form) => DOSE_FORMS[form].nutrient === nutrient);

const MICROGRAMS = { g: 1_000_000, mg: 1000, µg: 1 } as const;
/** Micrograms in one international unit. Vitamin A's is for retinol only. */
const IU: Partial<Record<SupplementNutrient, number>> = { vitamin_a: 0.3, vitamin_d: 0.025 };
export type Dose = { nutrient: SupplementNutrient; amount: number; unit: DoseUnit; form: DoseForm | null };

export function doseProblem({ nutrient, unit, form }: Omit<Dose, 'amount'>): string | null {
  if (form && DOSE_FORMS[form].nutrient !== nutrient) return 'That form belongs to another nutrient';
  if (unit !== 'IU') return null;
  if (!IU[nutrient]) return nutrient === 'vitamin_e' ? 'Use the mg on the label, not IU' : 'IU only works for vitamins A and D';
  return form === 'beta_carotene' ? 'Use the mg or µg on the label, not IU' : null;
}
/** The amount in the unit the rest of the site uses, before allowing for its form. */
export function doseAmount({ nutrient, amount, unit }: Dose): number {
  return (amount * (unit === 'IU' ? IU[nutrient] ?? 0 : MICROGRAMS[unit])) / MICROGRAMS[NUTRIENTS[nutrient].unit as keyof typeof MICROGRAMS];
}

export type Supplement = { name: string; timesPerWeek: number; doses: Dose[] };
export type DailyDose = { name: string; nutrient: SupplementNutrient; form: DoseForm | null; amount: number; counts: number };
/** What you take on an average day. With no form given, the amount counts as written. */
export const dailyDoses = (supplements: Supplement[]): DailyDose[] => supplements.flatMap(({ name, timesPerWeek, doses }) => doses.map((dose) => {
  const amount = (doseAmount(dose) * timesPerWeek) / 7;
  return { name, nutrient: dose.nutrient, form: dose.form, amount, counts: amount * (dose.form ? DOSE_FORMS[dose.form].counts : 1) };
}));
export function addDoses(doses: DailyDose[]): Partial<Record<NutritionRow, number>> {
  const total: Partial<Record<NutritionRow, number>> = {};
  for (const { nutrient, counts } of doses) {
    const row = NUTRITION_KEYS.find((key) => (NUTRITION_ROWS[key].parts as readonly Nutrient[]).includes(nutrient))!;
    total[row] = (total[row] ?? 0) + counts;
  }
  return total;
}

export type OverLimit = { nutrient: NutritionRow; label: string; unit: string; food: number; supplements: number; total: number; limit: number; limitKind: LimitKind; limitCovers: LimitCovers; sourceUrl: string };
const NICOTINAMIDE = { limit: 900, sourceUrl: `${PAGES}/niacin` };

/** Limits you go over on an average day. A missing food value can only make the true figure higher, so these hold either way. */
export function overLimits(targets: DailyTarget[], foodAmount: (nutrient: Nutrient) => number, doses: DailyDose[]): OverLimit[] {
  // A dose with no form given is treated as the kind the limit is for.
  const taken = (nutrient: SupplementNutrient, forms?: DoseForm[]) => doses.filter((dose) => dose.nutrient === nutrient && (!forms || !dose.form || forms.includes(dose.form))).reduce((sum, dose) => sum + dose.amount, 0);
  const counted = addDoses(doses);
  const found = targets.flatMap((target): OverLimit[] => {
    const { nutrient, limit, limitKind, limitCovers, sourceUrl } = target;
    if (limit === null || !limitKind || !limitCovers) return [];
    const { label, unit, parts } = NUTRITION_ROWS[nutrient];
    const [food, supplements] = {
      total: () => [(parts as readonly Nutrient[]).reduce((sum, part) => sum + foodAmount(part), 0), counted[nutrient] ?? 0],
      supplements: () => [0, counted[nutrient] ?? 0],
      retinol: () => [foodAmount('retinol'), taken('vitamin_a', ['retinol'])],
      folic_acid: () => [foodAmount('folic_acid'), taken('folate', ['folic_acid'])],
      nicotinic_acid: () => [0, taken('niacin', ['nicotinic_acid'])],
    }[limitCovers]() as [number, number];
    return [{ nutrient, label, unit, food, supplements, total: food + supplements, limit, limitKind, limitCovers, sourceUrl }];
  });
  const nicotinamide = doses.filter(({ form }) => form === 'nicotinamide').reduce((sum, { amount }) => sum + amount, 0);
  found.push({ nutrient: 'niacin', label: 'Vitamin B3 as nicotinamide', unit: 'mg', food: 0, supplements: nicotinamide, total: nicotinamide, ...NICOTINAMIDE, limitKind: 'upper_level', limitCovers: 'supplements' });
  return found.filter(({ total, limit }) => total > limit * (1 + 1e-9));
}
