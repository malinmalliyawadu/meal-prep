import type { MealView } from '@/services/batches';

export const countPortions = (count: number) => `${count} ${count === 1 ? 'portion' : 'portions'}`;

const LABELS: Record<MealView['status'], string> = {
  eaten: 'Eaten', swapped: 'Swapped', assumed: 'Assumed eaten', planned: 'Planned', skipped: 'Skipped', no_batch: 'No batch', not_recorded: 'Not recorded',
};
export const mealStatus = ({ status }: Pick<MealView, 'status'>) => LABELS[status];
