'use client';
import { useState, useTransition, type FormEvent } from 'react';
import { saveRegularFoodAction } from '@/app/actions';
import { showGrams } from '@/lib/match-text';
import type { RegularFood } from '@/services/diet';
import { problemFrom } from '../save';

type Measure = { label: string; grams: number; from: string };
type Props = { foodId: string; saved: RegularFood | null; measures: Measure[]; usdaFoods: { id: string; name: string }[]; usdaFoodId: string | null };

export function FoodForm({ foodId, saved, measures, usdaFoods, usdaFoodId }: Props) {
  const [measure, setMeasure] = useState(saved ? saved.measure ?? '' : measures[0]?.label ?? '');
  const [quantity, setQuantity] = useState(String(saved?.quantity ?? (measures.length ? 1 : 100)));
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const chosen = measures.find(({ label }) => label === measure);
  const total = Number(quantity) * (chosen?.grams ?? 1);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    start(async () => setError(await problemFrom(saveRegularFoodAction(saved?.id ?? null, {
      foodId, usdaFoodId: String(form.get('usda') ?? '') || null, quantity: Number(quantity), measure: measure || null, guess: form.has('guess'), timesPerWeek: Number(form.get('times')),
    }))));
  }
  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">How much each time<input type="number" inputMode="decimal" min={0} step="any" required value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
      <label className="field">Measure
        <select value={measure} onChange={(event) => setMeasure(event.target.value)}>
          <option value="">Grams</option>
          {measures.map(({ label, grams }) => <option key={label} value={label}>{label}, {showGrams(grams)}</option>)}
        </select>
      </label>
      <p className="muted">{chosen ? `${total > 0 ? `${showGrams(total)} in all. ` : ''}Weight from ${chosen.from}.` : 'Weigh only the part you eat.'}</p>
      <label className="check"><input name="guess" type="checkbox" defaultChecked={saved?.guess} />This amount is a guess</label>
      <label className="field">Times a week<input name="times" type="number" inputMode="decimal" min={0} max={100} step="any" required defaultValue={saved?.timesPerWeek ?? 7} /></label>
      {usdaFoods.length > 0 && (
        <label className="field">Vitamin K, from the USDA
          <select name="usda" defaultValue={usdaFoodId ?? ''}>
            <option value="">None</option>
            {usdaFoods.map((food) => <option key={food.id} value={food.id}>{food.name}</option>)}
          </select>
        </label>
      )}
      <p className="error" role="alert">{error}</p>
      <button className="button" disabled={pending}>{pending ? 'Saving' : 'Save food'}</button>
    </form>
  );
}
