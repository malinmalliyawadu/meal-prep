import { TIMES_A_WEEK, type Idea } from '@/domain/food-ideas';
import type { NutrientTotal, NutritionRow } from '@/domain/nutrition';
import { forOneMeal, type DailyTarget, type LimitCovers, type LimitKind, type OfficialTarget } from '@/domain/targets';

/** Figures are estimates, so three digits is as exact as they get. */
export function showAmount(amount: number, unit: string): string {
  const shown = amount >= 100 ? Math.round(amount).toLocaleString('en-NZ') : amount >= 10 ? String(Math.round(amount)) : amount >= 1 ? String(Math.round(amount * 10) / 10) : amount >= 0.01 ? String(Math.round(amount * 100) / 100) : amount > 0 ? 'under 0.01' : '0';
  return `${shown} ${unit}`;
}
/** Rounds down, so 79.9% never reads as the 80% that is needed. */
export const showCoverage = (coverage: number) => `${Math.floor(coverage * 100 + 1e-6)}%`;
/** "Mostly beef mince 62%, brown lentils 14%". */
export function showContributors({ contributors }: NutrientTotal): string {
  const top = contributors.filter(({ share }) => share >= 0.05).slice(0, 3);
  return top.length ? `Mostly ${top.map(({ name, share }) => `${name.toLowerCase()} ${Math.round(share * 100)}%`).join(', ')}` : '';
}

const LIMIT_NAMES: Record<LimitKind, string> = { upper_level: 'Upper limit', prudent: 'No official upper limit. Suggested maximum', reduce: 'Aim for less than' };
const LIMIT_SCOPES: Record<LimitCovers, string> = {
  total: '', supplements: ' from supplements only, not food', retinol: ' as retinol only, not the kind in vegetables',
  folic_acid: ' as folic acid from supplements and fortified food', nicotinic_acid: ' as nicotinic acid from supplements and fortified food',
};
/** "Upper limit 350 mg from supplements only, not food". Empty when the source sets none. */
export function describeLimit({ limit, limitKind, limitCovers, unit }: Pick<OfficialTarget, 'limit' | 'limitKind' | 'limitCovers' | 'unit'>): string {
  return limit === null || !limitKind || !limitCovers ? '' : `${LIMIT_NAMES[limitKind]} ${showAmount(limit, unit)}${LIMIT_SCOPES[limitCovers]}`;
}

export const showNumber = (value: number) => String(Math.round(value * 10) / 10);
/** "45% of one meal’s share, 330 mg". Sodium is compared with the most to have. */
export function showMealShare(amount: number, target: DailyTarget, mealShare: number): string {
  const { amount: share, most } = forOneMeal(target, mealShare);
  return `${Math.round((amount / share) * 100)}% of ${most ? 'the most for one meal' : 'one meal’s share'}, ${showAmount(share, target.unit)}`;
}

export const showPercent = (percent: number) => `${percent > 0 && percent < 1 ? 'under 1' : Math.floor(percent + 1e-6)}%`;
/** "Add 60 g of frozen spinach to each portion of Lo mein". Says "every batch" when it suits more than two recipes and that is all of them. */
export function describeIdea({ kind, name, recipes, grams, share, what }: Idea, recipeCount = 0): string {
  const where = recipes.length > 2 && recipes.length === recipeCount ? 'every batch' : recipes.length > 1 ? `${recipes.slice(0, -1).join(', ')} and ${recipes.at(-1)}` : recipes[0];
  if (kind === 'eat') return `Have ${grams} g of ${name}, ${TIMES_A_WEEK} times a week`;
  return kind === 'add' ? `Add ${grams} g of ${name} to ${where === 'every batch' ? 'every portion' : `each portion of ${where}`}` : `Swap ${share < 1 ? `half of ${what}` : what} for ${name} in ${where}`;
}
/** "About 1.2 mg more", or "Under 0.01 g more". */
export const describeGain = (amount: number, unit: string) => (amount < 0.01 ? `Under 0.01 ${unit} more` : `About ${showAmount(amount, unit)} more`);
/** Things a food record cannot show, for the nutrients they matter to. */
export const NUTRIENT_CAUTIONS: Partial<Record<NutritionRow, string>> = {
  vitamin_d: 'You also make vitamin D from sunlight, which isn’t counted here',
  iodine: 'This depends on whether your salt is iodised, so check which salt you matched',
  iron: 'Your body takes in more iron from meat and fish than from plants, so this is a rough guide',
  zinc: 'Your body takes in less zinc from meals high in wholegrains and pulses, so this is a rough guide',
};
