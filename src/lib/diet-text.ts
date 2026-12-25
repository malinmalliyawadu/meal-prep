import { DOSE_FORMS, type Dose, type OverLimit } from '@/domain/supplements';
import { NUTRIENTS } from '@/domain/nutrients';
import type { RegularFood } from '@/services/diet';
import { showGrams } from './match-text';
import { describeLimit, showAmount } from './nutrition-text';

const tidy = (value: number) => String(Math.round(value * 100) / 100);
/** "every day", "3 times a week". */
export const showTimes = (times: number) => (times === 7 ? 'every day' : times === 1 ? 'once a week' : times === 14 ? 'twice a day' : `${tidy(times)} times a week`);
/** "2 × 1 slice, about 78 g". */
export const showFoodAmount = ({ quantity, measure, grams, guess }: Pick<RegularFood, 'quantity' | 'measure' | 'grams' | 'guess'>) => `${measure ? `${quantity === 1 ? '' : `${tidy(quantity)} × `}${measure}, ` : ''}${guess ? 'about ' : ''}${showGrams(grams)}`;
export const showDose = ({ nutrient, amount, unit, form }: Dose) => `${NUTRIENTS[nutrient].label.replace(/ \(.*/, '')} ${amount.toLocaleString('en-NZ')} ${unit}${form ? ` as ${DOSE_FORMS[form].label.replace(/^[A-Z]/, (first) => first.toLowerCase())}` : ''}`;

const OVER: Record<OverLimit['limitKind'], string> = { upper_level: 'over the upper limit', prudent: 'over the suggested maximum', reduce: 'more than the amount to stay under' };
/** "Magnesium is over the upper limit" and the figures behind it. */
export function describeOver(over: OverLimit, foodName = 'regular foods') {
  const parts = [over.food > 0 && `${showAmount(over.food, over.unit)} from ${foodName}`, over.supplements > 0 && `${showAmount(over.supplements, over.unit)} from supplements`].filter(Boolean);
  return { title: `${over.label} is ${OVER[over.limitKind]}`, detail: `An average day has at least ${parts.join(' and ')}. ${describeLimit(over)}.` };
}
