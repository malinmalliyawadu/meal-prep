import type { NutrientTotal, NutritionRow } from './nutrition';
import { forOneMeal, type DailyTarget } from './targets';

/** Worst first. "below_yours" is under a target you set yourself, which says nothing about being low. */
export const GAP_STATUSES = ['likely_low', 'below_yours', 'too_much', 'on_track', 'not_enough_data'] as const;
export type GapStatus = (typeof GAP_STATUSES)[number];
export type Gap = {
  key: NutritionRow; label: string; unit: string; status: GapStatus;
  /** What an average day has. Empty when no food in it has a value. */
  food: number | null; supplements: number; total: number;
  /** Your target, or the most to have for sodium. */
  goal: number; most: boolean; percent: number;
  /** Measured against an adequate intake, which rests on weaker evidence than an average need. */
  weaker: boolean;
  target: DailyTarget; from: NutrientTotal;
};

const enoughOf = (total: number, needed: number) => total >= needed * (1 - 1e-9);

/** Compares an average day with a daily target. */
export function compareDay(from: NutrientTotal, supplements: number, target: DailyTarget): Gap {
  const { amount: goal, most } = forOneMeal(target, 100);
  const total = (from.amount ?? 0) + supplements;
  const status: GapStatus = !from.enough ? 'not_enough_data'
    : most ? (total > goal * (1 + 1e-9) ? 'too_much' : 'on_track')
      : !enoughOf(total, target.ear ?? target.amount) ? 'likely_low'
        : target.yours !== null && !enoughOf(total, target.yours) ? 'below_yours' : 'on_track';
  return { key: from.key, label: from.label, unit: from.unit, status, food: from.amount, supplements, total, goal, most, percent: (total / goal) * 100, weaker: target.ear === null, target, from };
}

/** Compares an average meal with its share of the day. One meal cannot show that you are low, so it never says so. */
export function compareMeal(from: NutrientTotal, target: DailyTarget, mealShare: number): Gap {
  const { amount: goal, most } = forOneMeal(target, mealShare);
  const total = from.amount ?? 0;
  return { key: from.key, label: from.label, unit: from.unit, status: from.enough ? 'on_track' : 'not_enough_data', food: from.amount, supplements: 0, total, goal, most, percent: (total / goal) * 100, weaker: target.ear === null, target, from };
}

/** Biggest gap first. An amount to stay under is not a gap, so it goes after them. */
export const sortGaps = (gaps: Gap[]) => [...gaps].sort((a, b) => GAP_STATUSES.indexOf(a.status) - GAP_STATUSES.indexOf(b.status) || Number(a.most) - Number(b.most) || a.percent - b.percent);
