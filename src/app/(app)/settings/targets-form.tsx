'use client';
import { Target } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition, type FormEvent } from 'react';
import { saveNutritionProfileAction } from '@/app/actions';
import { SEXES, type Sex } from '@/domain/targets';
import type { NutritionProfile } from '@/services/targets';

const LABELS: Record<Sex, string> = { female: 'Female', male: 'Male' };

export function TargetsForm({ profile }: { profile: NutritionProfile | null }) {
  const [message, setMessage] = useState<{ error?: string; ok?: string }>({});
  const [pending, start] = useTransition();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const sex = SEXES.find((option) => option === form.get('sex'));
    if (!sex) { setMessage({ error: 'Choose female or male.' }); return; }
    const protein = String(form.get('protein') ?? '').trim();
    start(async () => {
      const result = await saveNutritionProfileAction({ dateOfBirth: String(form.get('born')), sex, proteinTarget: protein ? Number(protein) : null }).catch(() => ({ error: 'Couldn’t reach the server. Try again.' }));
      setMessage(result?.error ? result : { ok: 'Saved.' });
    });
  }
  return (
    <form className="stack" onSubmit={submit}>
      <p className="muted">Official daily targets for Australia and New Zealand depend on age and sex.</p>
      <label className="field">Date of birth<input name="born" type="date" required defaultValue={profile?.dateOfBirth} /></label>
      <div className="field">
        <span id="sex-label">Sex</span>
        <fieldset className="segments two" aria-labelledby="sex-label">
          {SEXES.map((option) => <label key={option}><input type="radio" name="sex" value={option} required defaultChecked={profile?.sex === option} />{LABELS[option]}</label>)}
        </fieldset>
      </div>
      <label className="field">Your protein target, grams a day (optional)<input name="protein" type="number" inputMode="decimal" min={20} max={400} step="any" defaultValue={profile?.proteinTarget ?? ''} /></label>
      <p className="muted">Leave this empty to use the official target, which does not allow for strength training.</p>
      <button className="button quiet" disabled={pending}>{pending ? 'Saving' : 'Save'}</button>
      <p className={message.error ? 'error' : 'muted'} role="status">{message.error ?? message.ok}</p>
      {profile && <Link className="button quiet" href="/targets"><Target aria-hidden />See your daily targets</Link>}
    </form>
  );
}
