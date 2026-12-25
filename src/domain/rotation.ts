import { weeksBetween } from './dates';

/**
 * Which place in the order a week lands on, counting from the anchor.
 * Each skipped week before it holds the order back by one, so nothing is lost.
 */
export function placeInOrder(week: string, plan: { anchorWeek: string; anchorPlace: number; length: number; skippedWeeks: string[] }): number | null {
  if (plan.length === 0 || week < plan.anchorWeek) return null;
  const skips = plan.skippedWeeks.filter((skipped) => skipped >= plan.anchorWeek && skipped < week).length;
  return (plan.anchorPlace + weeksBetween(plan.anchorWeek, week) - skips) % plan.length;
}
