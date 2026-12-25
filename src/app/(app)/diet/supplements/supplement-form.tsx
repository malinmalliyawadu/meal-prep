'use client';
import { Plus, X } from 'lucide-react';
import { useRef, useState, useTransition, type FormEvent } from 'react';
import { saveSupplementAction } from '@/app/actions';
import { NUTRIENTS } from '@/domain/nutrients';
import { DOSE_FORMS, DOSE_UNITS, formsOf, SUPPLEMENT_NUTRIENTS, type DoseForm, type DoseUnit, type SupplementNutrient } from '@/domain/supplements';
import type { SavedSupplement } from '@/services/diet';
import { problemFrom } from '../save';

type Row = { key: number; nutrient: SupplementNutrient | ''; amount: string; unit: DoseUnit; form: DoseForm | '' };
const blank = (key: number): Row => ({ key, nutrient: '', amount: '', unit: 'mg', form: '' });

export function SupplementForm({ saved }: { saved: SavedSupplement | null }) {
  const next = useRef(saved?.doses.length ?? 1);
  const [rows, setRows] = useState<Row[]>(saved ? saved.doses.map((dose, key) => ({ key, nutrient: dose.nutrient, amount: String(dose.amount), unit: dose.unit, form: dose.form ?? '' })) : [blank(0)]);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const change = (key: number, changes: Partial<Row>) => setRows((all) => all.map((row) => (row.key === key ? { ...row, ...changes } : row)));
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const doses = rows.flatMap(({ nutrient, amount, unit, form: kind }) => (nutrient ? [{ nutrient, amount: Number(amount), unit, form: kind || null }] : []));
    start(async () => setError(await problemFrom(saveSupplementAction(saved?.id ?? null, { name: String(form.get('name')), timesPerWeek: Number(form.get('times')), doses }))));
  }
  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">Name<input name="name" required maxLength={200} defaultValue={saved?.name} /></label>
      <label className="field">Times a week<input name="times" type="number" inputMode="decimal" min={0} max={100} step="any" required defaultValue={saved?.timesPerWeek ?? 7} /></label>
      <p className="muted">Copy the amounts from the label, for what you take each time. If a dose is 2 tablets, use the amount in 2. Use the nutrient’s own weight, such as magnesium, not magnesium citrate.</p>
      {rows.map(({ key, nutrient, amount, unit, form }, index) => {
        const forms = nutrient ? formsOf(nutrient) : [];
        return (
          <fieldset className="dose" key={key}>
            <legend className="visually-hidden">Nutrient {index + 1}</legend>
            <label className="field">Nutrient
              <select required value={nutrient} onChange={(event) => { const chosen = event.target.value as SupplementNutrient | ''; change(key, { nutrient: chosen, form: '', ...(chosen && { unit: NUTRIENTS[chosen].unit as DoseUnit }) }); }}>
                <option value="">Choose one</option>
                {SUPPLEMENT_NUTRIENTS.map((option) => <option key={option} value={option}>{NUTRIENTS[option].label.replace(/ \((?:retinol|alpha|niacin|dietary).*/, '')}</option>)}
              </select>
            </label>
            {rows.length > 1 && <button type="button" className="icon-button" aria-label={`Remove nutrient ${index + 1}`} onClick={() => setRows((all) => all.filter((row) => row.key !== key))}><X aria-hidden /></button>}
            <label className="field">Amount<input type="number" inputMode="decimal" min={0} step="any" required value={amount} onChange={(event) => change(key, { amount: event.target.value })} /></label>
            <label className="field">Unit<select value={unit} onChange={(event) => change(key, { unit: event.target.value as DoseUnit })}>{DOSE_UNITS.map((option) => <option key={option} value={option}>{option === 'µg' ? 'µg (mcg)' : option}</option>)}</select></label>
            {forms.length > 0 && (
              <label className="field dose-form">Form
                <select value={form} onChange={(event) => change(key, { form: event.target.value as DoseForm | '' })}>
                  <option value="">The label doesn’t say</option>
                  {forms.map((option) => <option key={option} value={option}>{DOSE_FORMS[option].label}</option>)}
                </select>
              </label>
            )}
          </fieldset>
        );
      })}
      <button type="button" className="button quiet" onClick={() => setRows((all) => [...all, blank(next.current++)])}><Plus aria-hidden />Add a nutrient</button>
      <p className="error" role="alert">{error}</p>
      <button className="button" disabled={pending}>{pending ? 'Saving' : 'Save supplement'}</button>
    </form>
  );
}
