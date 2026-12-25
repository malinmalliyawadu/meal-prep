import type { NutritionRow } from './nutrition';

export const SEXES = ['female', 'male'] as const;
export type Sex = (typeof SEXES)[number];
/** rdi: enough for nearly everyone. ai: used where the evidence is too thin for an RDI. */
export const TARGET_KINDS = ['rdi', 'ai'] as const;
export type TargetKind = (typeof TARGET_KINDS)[number];
/** upper_level: official safe limit. prudent: the source sets no upper level but suggests this. reduce: less than this helps prevent chronic disease. */
export const LIMIT_KINDS = ['upper_level', 'prudent', 'reduce'] as const;
export type LimitKind = (typeof LIMIT_KINDS)[number];
export const LIMIT_COVERS = ['total', 'supplements', 'retinol', 'folic_acid', 'nicotinic_acid'] as const;
export type LimitCovers = (typeof LIMIT_COVERS)[number];

/** The source groups adults from 19 for most nutrients. */
export const YOUNGEST = 19;

export type OfficialTarget = {
  nutrient: NutritionRow; ageFrom: number; ageTo: number | null; unit: string; amount: number; kind: TargetKind; ear: number | null;
  limit: number | null; limitKind: LimitKind | null; limitCovers: LimitCovers | null; sourceUrl: string; checkedOn: string;
};
/** "yours" is your own target, used in place of the official amount. The official figures are kept beside it. */
export type DailyTarget = OfficialTarget & { yours: number | null };

/** What one meal should cover. For sodium that is a share of the most to have, not of the least. */
export function forOneMeal(target: DailyTarget, mealShare: number): { amount: number; most: boolean } {
  const most = target.limitKind === 'reduce' && target.limit !== null;
  return { amount: ((most ? target.limit! : target.yours ?? target.amount) * mealShare) / 100, most };
}

/** Whole years, with both dates as YYYY-MM-DD. */
export function ageOn(born: string, today: string): number {
  return Number(today.slice(0, 4)) - Number(born.slice(0, 4)) - (today.slice(5) < born.slice(5) ? 1 : 0);
}

/** Picks one row per nutrient. Age groups differ between nutrients, as the 2026 revisions use new ones. */
export function pickTargets(rows: OfficialTarget[], age: number, proteinTarget: number | null): DailyTarget[] {
  return rows.filter((row) => row.ageFrom <= age && (row.ageTo === null || age < row.ageTo)).map((row) => ({ ...row, yours: row.nutrient === 'protein' ? proteinTarget : null }));
}
