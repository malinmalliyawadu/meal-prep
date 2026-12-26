import { addDays } from './dates';

export const MEALS = ['lunch', 'dinner'] as const;
export type Meal = (typeof MEALS)[number];
export const MEAL_LABELS: Record<Meal, string> = { lunch: 'Lunch', dinner: 'Dinner' };
export const MARKS = ['eaten', 'swapped', 'skipped'] as const;
export type Mark = (typeof MARKS)[number];

/** The batch a meal is using, and the one it moves to when that runs out. */
export type Plan = { current: string | null; next: string | null };
export type Plans = Record<Meal, Plan>;
export type MealRecord = { date: string; meal: Meal; status: Mark; batchId: string | null; assumed: boolean };
/**
 * assumed: the day has passed and nobody said otherwise, so it counts as eaten.
 * no_batch: still to come, with nothing to eat. not_recorded: the day has passed and nothing is known.
 */
export type MealStatus = Mark | 'assumed' | 'planned' | 'no_batch' | 'not_recorded';
export type PlannedMeal = { date: string; meal: Meal; status: MealStatus; batchId: string | null; /** The meal's batches at this point. */ plan: Plan };
export type Left = ReadonlyMap<string, number>;

/** Meals where nobody knows what was eaten, or will be. These are missing, not zero. */
export const isUnknown = (status: MealStatus) => status === 'skipped' || status === 'no_batch' || status === 'not_recorded';

/** Moves a meal to its next batch once the current one is empty. */
export function moveOn({ current, next }: Plan, left: Left): Plan {
  const has = (id: string | null) => id !== null && (left.get(id) ?? 0) > 0;
  const following = has(next) && next !== current ? next : null;
  return has(current) ? { current, next: following } : { current: following, next: null };
}

type Walk = {
  plans: Plans; left: Left; records: MealRecord[]; from: string; to: string; today: string;
  /** Finds a batch for a meal that has none. Used to work out when to cook, not to change the plan. */
  findSpare?: (left: Left, plans: Plans) => string | null;
};
/**
 * Goes through the days in order, lunch before dinner, using one portion a meal.
 * Records are already taken off "left", so only meals without one use a portion here.
 */
export function walkDays({ plans: start, left: had, records, from, to, today, findSpare }: Walk) {
  const plans: Plans = { ...start };
  const left = new Map(had);
  const known = new Map(records.map((record) => [`${record.date} ${record.meal}`, record]));
  const meals: PlannedMeal[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    for (const meal of MEALS) {
      plans[meal] = moveOn(plans[meal], left);
      const record = known.get(`${date} ${meal}`);
      if (record) {
        meals.push({ date, meal, status: record.assumed ? 'assumed' : record.status, batchId: record.batchId, plan: plans[meal] });
        continue;
      }
      const spare = plans[meal].current ? null : findSpare?.(left, plans);
      if (spare) plans[meal] = { current: spare, next: null };
      const { current } = plans[meal];
      if (current) left.set(current, left.get(current)! - 1);
      const passed = date < today;
      meals.push({ date, meal, batchId: current, plan: plans[meal], status: current ? (passed ? 'assumed' : 'planned') : passed ? 'not_recorded' : 'no_batch' });
    }
  }
  return { meals, plans, left };
}

/** Lunch needs cooking the day before. Dinner can be cooked that day. */
export const cookDayFor = ({ date, meal }: { date: string; meal: Meal }, today: string) => (meal === 'lunch' && date > today ? addDays(date, -1) : date);
