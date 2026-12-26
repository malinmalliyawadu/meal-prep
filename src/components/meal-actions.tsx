'use client';
import { Check, Repeat2, SkipForward, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { markMealAction } from '@/app/actions';
import { MEAL_LABELS, type Meal, type MealStatus } from '@/domain/meals';
import { problemWith } from '@/lib/run-action';

/** "date" is the day on screen, so a page left open past midnight never marks the wrong day. */
export function MealActions({ meal, date, status, canSwitch }: { meal: Meal; date: string; status: MealStatus; canSwitch: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const mark = (to: 'eaten' | 'skipped' | 'clear') => start(async () => setError(await problemWith(markMealAction({ meal, date, status: to }))));
  const name = <span className="visually-hidden"> {MEAL_LABELS[meal].toLowerCase()}</span>;
  const waiting = status === 'planned' || status === 'no_batch';
  return (
    <>
      {status === 'planned' && <button className="button on-dish-solid" disabled={pending} onClick={() => mark('eaten')}><Check aria-hidden />Eaten{name}</button>}
      {canSwitch && <Link className={status === 'no_batch' ? 'button on-dish-solid' : 'button on-dish-soft'} href={`/switch/${meal}`}><Repeat2 aria-hidden />Switch{name}</Link>}
      {waiting && <button className="button on-dish-soft" disabled={pending} onClick={() => mark('skipped')}><SkipForward aria-hidden />Skip{name}</button>}
      {!waiting && <button className="button on-dish-soft" disabled={pending} onClick={() => mark('clear')}><Undo2 aria-hidden />Undo{name}</button>}
      {error && <p className="log-error" role="alert">{error}</p>}
    </>
  );
}
