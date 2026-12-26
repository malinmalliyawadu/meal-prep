'use client';
import { useState, useTransition, type FormEvent } from 'react';
import { addLeftoversAction } from '@/app/actions';
import { readUseFor, UseForFields, type CurrentBatches } from '@/components/use-for';
import { MAX_PORTIONS } from '@/domain/constants';
import { problemWith } from '@/lib/run-action';

export function LeftoversForm({ recipes, current }: { recipes: { id: string; name: string }[]; current: CurrentBatches }) {
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    start(async () => setError(await problemWith(addLeftoversAction({ recipeId: String(form.get('recipe')), portionsLeft: Number(form.get('portions')), useFor: readUseFor(form) }))));
  }
  return (
    <form className="stack leftovers" onSubmit={submit}>
      <label className="field">Recipe<select name="recipe" required defaultValue=""><option value="" disabled>Choose a recipe</option>{recipes.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
      <label className="field">Portions left<input name="portions" type="number" inputMode="numeric" min={1} max={MAX_PORTIONS} required defaultValue={1} /></label>
      <UseForFields current={current} />
      <p className="error" role="alert">{error}</p>
      <button className="button" disabled={pending}>{pending ? 'Saving' : 'Add leftovers'}</button>
    </form>
  );
}
