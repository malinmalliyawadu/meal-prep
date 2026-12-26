import { MEAL_LABELS, MEALS, type Meal } from '@/domain/meals';
import type { UseFor } from '@/services/batches';

/** The name of each meal's batch, or nothing. */
export type CurrentBatches = Record<Meal, string | null>;

/** Asks which meals a new batch is for. A meal with no batch starts on it unless you say otherwise. */
export function UseForFields({ current }: { current: CurrentBatches }) {
  return (
    <div className="stack">
      {MEALS.map((meal) => (
        <label className="field" key={meal}>{MEAL_LABELS[meal]}
          <select name={meal} defaultValue={current[meal] ? '' : 'now'}>
            <option value="">{current[meal] ? `Keep ${current[meal]}` : 'Not this batch'}</option>
            <option value="now">Start on this now</option>
            {current[meal] && <option value="next">Have this next</option>}
          </select>
        </label>
      ))}
    </div>
  );
}
export const readUseFor = (form: FormData): UseFor => Object.fromEntries(MEALS.flatMap((meal) => (form.get(meal) ? [[meal, form.get(meal)]] : [])));
