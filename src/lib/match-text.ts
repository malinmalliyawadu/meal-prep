import type { Confidence } from '@/domain/food-match';
import type { WeightUnit } from '@/domain/food-weight';

export const CONFIDENCE_LABELS: Record<Confidence, string> = { high: 'Likely match', medium: 'Close match, check it', low: 'Weak guess' };
export const unitName = (unit: WeightUnit) => (unit === 'each' ? 'one' : `one ${unit === 'ml' ? 'mL' : unit}`);
export const showGrams = (grams: number) => `${grams >= 10 ? Math.round(grams) : Math.round(grams * 10) / 10 || 'under 0.1'} g`;
export const matchHref = (ingredientId: string, canned: boolean, recipeId?: string) => {
  const query = new URLSearchParams({ ...(canned && { canned: '1' }), ...(recipeId && { recipe: recipeId }) }).toString();
  return `/foods/match/${ingredientId}${query ? `?${query}` : ''}` as const;
};
