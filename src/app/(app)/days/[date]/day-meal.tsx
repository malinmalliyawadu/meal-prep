'use client';
import { useState, useTransition } from 'react';
import { markMealAction } from '@/app/actions';
import { MEAL_LABELS, type Meal, type MealStatus } from '@/domain/meals';
import { mealStatus } from '@/lib/meal-text';
import { problemWith } from '@/lib/run-action';

type Option = { id: string; name: string; left: number };
type Props = { date: string; meal: Meal; status: MealStatus; future: boolean; batch: Option | null; batches: Option[] };

export function DayMeal({ date, meal, status, future, batch, batches }: Props) {
  const saved = status === 'skipped' ? 'skipped' : status === 'eaten' || status === 'swapped' ? batch!.id : '';
  const [value, setValue] = useState(saved);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const options = future ? [] : batch && !batches.some(({ id }) => id === batch.id) ? [batch, ...batches] : batches;
  const change = (next: string) => {
    setValue(next);
    start(async () => {
      const mark = next === '' ? { status: 'clear' as const } : next === 'skipped' ? { status: 'skipped' as const }
        : { status: batch && batch.id !== next ? 'swapped' as const : 'eaten' as const, batchId: next };
      const problem = await problemWith(markMealAction({ meal, date, ...mark }));
      setError(problem);
      if (problem) setValue(saved);
    });
  };
  const unmarked = status === 'assumed' ? `${batch!.name}, assumed eaten` : status === 'planned' ? `${batch!.name}, planned` : saved ? 'Clear this' : mealStatus({ status });
  return (
    <section>
      <label className="field">{MEAL_LABELS[meal]}
        <select value={value} disabled={pending} onChange={(event) => change(event.target.value)}>
          <option value="">{unmarked}</option>
          {options.map((option) => <option key={option.id} value={option.id}>{option.name} ({option.left} left)</option>)}
          <option value="skipped">Skipped, or had something else</option>
        </select>
      </label>
      <p className="error" role="alert">{error}</p>
    </section>
  );
}
