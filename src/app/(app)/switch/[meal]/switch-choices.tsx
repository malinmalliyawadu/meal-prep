'use client';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { markMealAction, setMealBatchAction } from '@/app/actions';
import type { Colour } from '@/domain/constants';
import type { Meal } from '@/domain/meals';
import { dishStyle } from '@/lib/dish-style';
import { countPortions } from '@/lib/meal-text';
import { problemWith } from '@/lib/run-action';

type Props = {
  meal: Meal; today: string; marked: boolean; todays: string | null; currentId: string | null; nextId: string | null;
  batches: { id: string; name: string; colour: Colour; left: number }[]; suggestion: { id: string; name: string } | null;
};
type When = 'now' | 'once' | 'next';

export function SwitchChoices({ meal, today, marked, todays, currentId, nextId, batches, suggestion }: Props) {
  const [when, setWhen] = useState<When>('now');
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const run = (batchId: string | null) => start(async () => setError(await problemWith(
    when === 'once' ? markMealAction({ meal, date: today, status: 'swapped', batchId: batchId! }, '/') : setMealBatchAction({ meal, [when === 'now' ? 'current' : 'next']: batchId }, '/'))));
  const hidden = when === 'once' ? todays : currentId;
  const shown = batches.filter(({ id }) => id !== hidden);
  const help = {
    now: marked ? `Today’s ${meal} is already marked, so this starts tomorrow.` : 'Every day from today, until it runs out.',
    once: `Today’s ${meal} only. Tomorrow goes back to the usual batch.`,
    next: currentId ? 'Starts when the current batch runs out.' : 'There’s no current batch, so this starts now.',
  }[when];
  return (
    <>
      <fieldset className="segments">
        <legend className="visually-hidden">When to use it</legend>
        {([['now', 'From now on'], ['once', 'Just today'], ['next', 'Up next']] as const).map(([value, label]) => <label key={value}><input type="radio" name="when" checked={when === value} onChange={() => setWhen(value)} />{label}</label>)}
      </fieldset>
      <p className="muted switch-help">{help}</p>
      <p className="error" role="alert">{error}</p>
      {shown.length > 0 ? (
        <ul className="lids">
          {shown.map((batch) => (
            <li key={batch.id}><button className="lid" style={dishStyle(batch.colour)} disabled={pending} onClick={() => run(batch.id)}><span className="lid-name">{batch.name}</span><span className="lid-left">{countPortions(batch.left)} left{batch.id === nextId && ', up next'}</span></button></li>
          ))}
        </ul>
      ) : (
        <div className="empty">
          <h2>No other batches</h2>
          {suggestion && <p>Next in your rotation is {suggestion.name}.</p>}
          {suggestion && <Link className="button" href={`/recipes/${suggestion.id}`}>Open recipe</Link>}
        </div>
      )}
      <div className="switch-foot">
        {when === 'next' && nextId && <button className="button quiet" disabled={pending} onClick={() => run(null)}>Have nothing next</button>}
        <Link className="button quiet" href="/batches/new">Add leftovers</Link>
      </div>
    </>
  );
}
