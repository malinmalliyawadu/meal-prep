'use client';
import { useState, useTransition, type FormEvent } from 'react';
import { saveDietSettingsAction } from '@/app/actions';
import { problemFrom } from './save';

export function DietSettings({ mealShare, mealsPerDay, coversMost }: { mealShare: number; mealsPerDay: number; coversMost: boolean }) {
  const [message, setMessage] = useState<{ error?: string; ok?: string }>({});
  const [pending, start] = useTransition();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    start(async () => {
      const error = await problemFrom(saveDietSettingsAction({ mealShare: Number(form.get('share')), mealsPerDay: Number(form.get('meals')), coversMost: form.has('covers') }));
      setMessage(error ? { error } : { ok: 'Saved.' });
    });
  }
  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">Prepped meals per day<input name="meals" type="number" inputMode="decimal" min={0.1} max={10} step="any" required defaultValue={mealsPerDay} /></label>
      <p className="muted">How many portions of your meal prep you eat on an average day.</p>
      <label className="field">Percent of the day one meal should cover<input name="share" type="number" inputMode="decimal" min={1} max={100} step="any" required defaultValue={mealShare} /></label>
      <p className="muted">33 is about a third of the day.</p>
      <label className="check"><input name="covers" type="checkbox" defaultChecked={coversMost} />This covers most of what I eat</label>
      <p className="muted">Tick this once your regular foods and supplements are all here. Until then, nothing is called likely low.</p>
      <button className="button quiet" disabled={pending}>{pending ? 'Saving' : 'Save'}</button>
      <p className={message.error ? 'error' : 'muted'} role="status">{message.error ?? message.ok}</p>
    </form>
  );
}
