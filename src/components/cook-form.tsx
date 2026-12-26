'use client';
import { X } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition, type FormEvent } from 'react';
import { logCookAction, saveCookAction } from '@/app/actions';
import { DEFAULT_PORTIONS, MAX_PORTIONS, RATINGS, type Colour, type Rating } from '@/domain/constants';
import { RATING_LABELS } from '@/domain/cooks';
import { dishStyle } from '@/lib/dish-style';
import type { Cook } from '@/services/cook-log';
import { problemWith } from '@/lib/run-action';
import { RATING_ICONS } from './rating';
import { readUseFor, UseForFields, type CurrentBatches } from './use-for';

type Props = { recipe: { id: string; name: string; colour: Colour }; cook: Cook | null; today: string; portions?: number; current?: CurrentBatches };

export function CookForm({ recipe, cook, today, portions = DEFAULT_PORTIONS, current }: Props) {
  const [rating, setRating] = useState<Rating | null>(cook?.rating ?? null);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const input = {
      ...(text('cookedOn') && { cookedOn: text('cookedOn') }), rating, notes: text('notes'),
      portions: text('portions') ? Number(text('portions')) : null,
    };
    start(async () => setError(await problemWith(cook ? saveCookAction(recipe.id, cook.id, input) : logCookAction({ ...input, recipeId: recipe.id, useFor: readUseFor(form) }))));
  }

  return (
    <form className="log" style={dishStyle(recipe.colour)} onSubmit={submit}>
      <header className="hero-bar">
        <p>{recipe.name}</p>
        <Link className="icon-button on-dish" href={`/recipes/${recipe.id}`} aria-label={cook ? 'Cancel' : 'Don’t log this cook'}><X aria-hidden /></Link>
      </header>
      <h1>{cook ? 'Edit this cook' : 'How was it?'}</h1>
      <fieldset className="ratings">
        <legend className="visually-hidden">Rating</legend>
        {RATINGS.map((value) => {
          const Icon = RATING_ICONS[value];
          return (
            <label key={value}>
              <input type="radio" name="rating" checked={rating === value} onChange={() => setRating(value)} />
              <Icon aria-hidden fill={value === 'love' && rating === value ? 'currentColor' : 'none'} />{RATING_LABELS[value]}
            </label>
          );
        })}
      </fieldset>
      <label className="field">Notes for next time<textarea name="notes" rows={3} defaultValue={cook?.notes} /></label>
      <div className="pair">
        <label className="field">Date<input name="cookedOn" type="date" max={today} defaultValue={cook ? cook.cookedOn ?? '' : today} required={!cook?.dateNote} /></label>
        <label className="field">Portions<input name="portions" type="number" inputMode="numeric" min={1} max={MAX_PORTIONS} defaultValue={cook ? cook.portions ?? '' : portions} /></label>
      </div>
      {current && <UseForFields current={current} />}
      {cook?.dateNote && <p>Currently “{cook.dateNote}”. Pick a date to replace that.</p>}
      {error && <p className="log-error" role="alert">{error}</p>}
      <button className="button log-save" disabled={pending}>{pending ? 'Saving' : cook ? 'Save changes' : 'Log this cook'}</button>
    </form>
  );
}
