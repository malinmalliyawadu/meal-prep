'use client';
import { ArrowLeft, Link2, Plus, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState, useTransition, type FormEvent } from 'react';
import { saveRecipeAction } from '@/app/actions';
import { AISLE_LABELS, AISLES, COLOUR_KEYS, COLOURS, DEFAULT_PORTIONS, type Aisle, type Colour } from '@/domain/constants';
import { INPUT_UNITS, type InputUnit } from '@/domain/units';
import { dishStyle } from '@/lib/dish-style';
import type { ImportedRecipe } from '@/services/import';
import type { listIngredients, Recipe } from '@/services/recipes';

type Line = { key: number; name: string; quantity: string; unit: InputUnit | ''; note: string; aisle: Aisle | ''; pantryStaple?: boolean; originalText: string | null };
type Step = { key: number; text: string };
const UNIT_LABELS: Partial<Record<InputUnit, string>> = { ml: 'mL', l: 'L' };

type Props = {
  recipe: Recipe | null;
  known: Awaited<ReturnType<typeof listIngredients>>;
  /** Read from a page or pasted text. Its amounts and steps replace the recipe's. Your name, tweaks and tags stay. */
  imported?: ImportedRecipe;
  onBack?: () => void;
};

export function RecipeForm({ recipe, known, imported, onBack }: Props) {
  // An empty aisle or staple flag means "keep what this ingredient already has".
  const nextKey = useRef(1000);
  const blankLine = (): Line => ({ key: nextKey.current++, name: '', quantity: '', unit: '', note: '', aisle: '', originalText: null });
  const [lines, setLines] = useState<Line[]>(() => (imported ?? recipe)?.ingredients.map((line, key) => ({
    key, name: line.name, quantity: line.quantity?.toString() ?? '', unit: line.unit ?? '', note: line.note, aisle: line.aisle, pantryStaple: line.pantryStaple, originalText: line.originalText,
  })) ?? []);
  const [steps, setSteps] = useState<Step[]>(() => (imported ?? recipe)?.steps.map((text, key) => ({ key, text })) ?? []);
  const [colour, setColour] = useState<Colour | null>(recipe?.colour ?? null);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();

  const setLine = (key: number, change: Partial<Line>) => setLines((all) => all.map((line) => (line.key === key ? { ...line, ...change } : line)));
  const nameLine = (key: number, name: string) => {
    const match = known.find((item) => item.name.toLowerCase() === name.trim().toLowerCase());
    setLine(key, { name, ...(match && { aisle: match.aisle, pantryStaple: match.pantryStaple }) });
  };

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const input = {
      name: text('name'), sourceUrl: text('sourceUrl') || null, servings: Number(text('servings')),
      proteinPerPortion: text('protein') ? Number(text('protein')) : null, tweaks: text('tweaks'),
      tags: text('tags').split(',').map((tag) => tag.trim()).filter(Boolean),
      status: form.has('draft') ? 'draft' as const : 'active' as const, ...(colour && { colour }),
      ingredients: lines.filter((line) => line.name.trim()).map(({ key: _, quantity, unit, aisle, ...line }) => ({ ...line, aisle: aisle || undefined, quantity: quantity ? Number(quantity) : null, unit: unit || null })),
      steps: steps.map((step) => step.text.trim()).filter(Boolean),
    };
    start(async () => setError((await saveRecipeAction(recipe?.id ?? null, input).catch((problem) => {
      if (problem?.digest?.startsWith('NEXT_')) throw problem; // Next uses this to redirect
      return { error: 'Couldn’t reach the server. Your changes are still here, so try again.' };
    }))?.error ?? ''));
  }

  return (
    <form className="page form" onSubmit={submit} style={colour ? dishStyle(colour) : undefined}>
      <header className="masthead">
        <h1>{imported ? 'Check the recipe' : recipe ? 'Edit recipe' : 'Add a recipe'}</h1>
        {onBack ? <button type="button" className="icon-button" onClick={onBack} aria-label="Back to import"><ArrowLeft aria-hidden /></button>
          : <Link className="icon-button" href={recipe ? `/recipes/${recipe.id}` : '/recipes'} aria-label="Cancel"><X aria-hidden /></Link>}
      </header>
      {!recipe && !imported && <Link className="button quiet import-offer" href="/recipes/import"><Link2 aria-hidden />Import from a link or text</Link>}
      {imported && (
        <div className="import-notes">
          <p>{!recipe ? 'Not saved yet.' : recipe.ingredients.length || recipe.steps.length ? `Saving replaces the ingredients and steps in ${recipe.name}.` : `Saving fills in ${recipe.name}.`} Compare the amounts, units and aisles with the original.</p>
          {imported.check.map((line) => <p key={line}><strong>{line}</strong></p>)}
        </div>
      )}

      <section className="stack">
        <label className="field">Name<input name="name" defaultValue={recipe?.name ?? imported?.name} required maxLength={200} /></label>
        <label className="field">Link to the original<input name="sourceUrl" type="url" inputMode="url" defaultValue={recipe?.sourceUrl ?? imported?.sourceUrl ?? ''} placeholder="https://" /></label>
        <div className="pair">
          <label className="field">Portions it makes<input name="servings" type="number" inputMode="numeric" min={1} max={100} defaultValue={imported?.servings ?? recipe?.servings ?? DEFAULT_PORTIONS} required /></label>
          <label className="field">Protein a portion, estimated (g)<input name="protein" type="number" inputMode="decimal" min={0} max={300} step="any" defaultValue={imported?.proteinPerPortion ?? recipe?.proteinPerPortion ?? ''} /></label>
        </div>
        <fieldset className="swatches">
          <legend>Dish colour</legend>
          {COLOUR_KEYS.map((key) => (
            <label key={key} style={dishStyle(key)} title={COLOURS[key].label}>
              <input type="radio" name="colour" checked={colour === key} onChange={() => setColour(key)} aria-label={COLOURS[key].label} />
            </label>
          ))}
        </fieldset>
      </section>

      <section>
        <h2>Ingredients</h2>
        <p className="muted">Enter the amounts for all the portions it makes. Pounds, ounces and cups are saved as metric.</p>
        <datalist id="known-ingredients">{known.map((item) => <option key={item.name} value={item.name} />)}</datalist>
        <ul className="lines">
          {lines.map((line, i) => (
            <li key={line.key}>
              {(imported || recipe?.status === 'draft') && line.originalText && <p className="line-original">{line.originalText}</p>}
              <input className="line-name" aria-label={`Ingredient ${i + 1}`} placeholder="Ingredient" list="known-ingredients" value={line.name} onChange={(e) => nameLine(line.key, e.target.value)} />
              <input className="line-quantity" aria-label="Quantity" placeholder="Amount" type="number" inputMode="decimal" min={0} step="any" value={line.quantity} onChange={(e) => setLine(line.key, { quantity: e.target.value })} />
              <select className="line-unit" aria-label="Unit" value={line.unit} onChange={(e) => setLine(line.key, { unit: e.target.value as InputUnit | '' })}>
                <option value="">whole</option>{INPUT_UNITS.map((unit) => <option key={unit} value={unit}>{UNIT_LABELS[unit] ?? unit}</option>)}
              </select>
              <select className="line-aisle" aria-label="Aisle" value={line.aisle} onChange={(e) => setLine(line.key, { aisle: e.target.value as Aisle | '' })}>
                {!line.aisle && <option value="">Choose an aisle</option>}
                {AISLES.map((aisle) => <option key={aisle} value={aisle}>{AISLE_LABELS[aisle]}</option>)}
              </select>
              <input className="line-note" aria-label="Preparation" placeholder="Preparation, like finely diced" value={line.note} onChange={(e) => setLine(line.key, { note: e.target.value })} />
              <label className="check line-staple"><input type="checkbox" checked={line.pantryStaple ?? false} onChange={(e) => setLine(line.key, { pantryStaple: e.target.checked })} />Pantry staple</label>
              <button type="button" className="icon-button line-remove" onClick={() => setLines((all) => all.filter((other) => other.key !== line.key))} aria-label={`Remove ${line.name || 'ingredient'}`}><Trash2 aria-hidden /></button>
            </li>
          ))}
        </ul>
        <button type="button" className="button quiet" onClick={() => setLines((all) => [...all, blankLine()])}><Plus aria-hidden />Add ingredient</button>
      </section>

      <section>
        <h2>Method</h2>
        <ol className="step-fields">
          {steps.map((step, i) => (
            <li key={step.key}>
              <textarea aria-label={`Step ${i + 1}`} rows={3} value={step.text} onChange={(e) => setSteps((all) => all.map((other) => (other.key === step.key ? { ...other, text: e.target.value } : other)))} />
              <button type="button" className="icon-button" onClick={() => setSteps((all) => all.filter((other) => other.key !== step.key))} aria-label={`Remove step ${i + 1}`}><Trash2 aria-hidden /></button>
            </li>
          ))}
        </ol>
        <button type="button" className="button quiet" onClick={() => setSteps((all) => [...all, { key: nextKey.current++, text: '' }])}><Plus aria-hidden />Add step</button>
      </section>

      <section className="stack">
        <h2>Yours</h2>
        <label className="field">My tweaks<textarea name="tweaks" rows={4} defaultValue={recipe?.tweaks} /></label>
        <label className="field">Tags, separated by commas<input name="tags" defaultValue={recipe?.tags.join(', ')} autoCapitalize="none" placeholder="freezer, chicken" /></label>
        <label className="check"><input type="checkbox" name="draft" defaultChecked={recipe?.status === 'draft'} />Keep as a draft, out of the rotation and shopping lists</label>
      </section>

      <div className="save-bar">
        <p className="error" role="alert">{error}</p>
        <button className="button" disabled={pending}>{pending ? 'Saving' : 'Save recipe'}</button>
      </div>
    </form>
  );
}
