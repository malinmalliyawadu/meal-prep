'use client';
import { useState, useTransition, type FormEvent } from 'react';
import { saveWeightAction } from '@/app/actions';
import type { OwnWeight, WeightUnit } from '@/domain/food-weight';
import { unitName } from '@/lib/match-text';

export function WeightForm({ ingredientId, unit, saved }: { ingredientId: string; unit: WeightUnit; saved: OwnWeight | null }) {
  const [message, setMessage] = useState<{ error?: string; ok?: string }>({});
  const [pending, start] = useTransition();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = String(form.get('grams') ?? '').trim();
    start(async () => {
      const result = await saveWeightAction({ ingredientId, unit, grams: text ? Number(text) : null, guess: form.has('guess') }).catch(() => ({ error: 'Couldn’t reach the server. Try again.' }));
      setMessage(result?.error ? result : { ok: text ? 'Saved.' : 'Using the database’s weight.' });
    });
  }
  return (
    <form className="weight-form" onSubmit={submit}>
      <label className="field">Grams in {unitName(unit)}<input name="grams" type="number" inputMode="decimal" min={0} step="any" defaultValue={saved?.grams ?? ''} placeholder="From the database" /></label>
      <label className="check"><input name="guess" type="checkbox" defaultChecked={saved?.guess} />This is a guess</label>
      <button className="button quiet" disabled={pending}>{pending ? 'Saving' : 'Save weight'}</button>
      <p className={message.error ? 'error' : 'muted'} role="status">{message.error ?? message.ok}</p>
    </form>
  );
}
