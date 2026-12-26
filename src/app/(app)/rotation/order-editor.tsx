'use client';
import { ArrowDown, ArrowUp, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { startTransition, useRef, useState, useTransition, ViewTransition } from 'react';
import { updateRotationAction } from '@/app/actions';
import { DEFAULT_PORTIONS, MAX_PORTIONS, type Colour } from '@/domain/constants';
import { dishStyle } from '@/lib/dish-style';
import type { Rotation } from '@/services/rotation';

type Dish = { id: string; name: string; colour: Colour };
type Row = { key: string; slotId?: string; recipe: Dish; portions: string };

export function OrderEditor({ rotation, recipes }: { rotation: Rotation; recipes: Dish[] }) {
  const [rows, setRows] = useState<Row[]>(() => rotation.order.map(({ slotId, recipe, portions }) => ({ key: slotId, slotId, recipe, portions: String(portions) })));
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const added = useRef(0);

  const change = (next: (rows: Row[]) => Row[]) => startTransition(() => setRows(next));
  const move = (from: number, by: number) => change((all) => {
    const next = [...all];
    const [row] = next.splice(from, 1);
    next.splice(from + by, 0, row!);
    return next;
  });
  const add = (id: string) => {
    const recipe = recipes.find((candidate) => candidate.id === id);
    if (!recipe) return;
    const key = `new-${added.current++}`;
    change((all) => [...all, { key, recipe, portions: String(DEFAULT_PORTIONS) }]);
  };
  const save = () => start(async () => {
    const result = await updateRotationAction({
      action: 'set_order',
      slots: rows.map(({ slotId, recipe, portions }) => ({ ...(slotId && { slotId }), recipeId: recipe.id, portions: Number(portions) })),
    }, '/').catch((problem) => {
      if (problem?.digest?.startsWith('NEXT_')) throw problem; // Next uses this to redirect
      return { error: 'Couldn’t reach the server. Your changes are still here, so try again.' };
    });
    setError(result?.error ?? '');
  });

  return (
    <main className="page form">
      <header className="masthead">
        <h1>Rotation</h1>
        <Link className="icon-button" href="/" aria-label="Cancel"><X aria-hidden /></Link>
      </header>
      <section>
        <p className="muted">What to cook next, from top to bottom. Cooking a recipe moves it to the end.</p>
        <ol className="order">
          {rows.map((row, i) => (
            <ViewTransition key={row.key}>
              <li style={dishStyle(row.recipe.colour)}>
                <h2>{row.recipe.name}</h2>
                <button className="icon-button on-dish" onClick={() => change((all) => all.filter((other) => other.key !== row.key))} aria-label={`Remove ${row.recipe.name}`}><Trash2 aria-hidden /></button>
                {i === 0 && <p>Cook next</p>}
                <div className="order-controls">
                  <label>Portions<input type="number" inputMode="numeric" min={1} max={MAX_PORTIONS} value={row.portions} onChange={(event) => setRows((all) => all.map((other) => (other.key === row.key ? { ...other, portions: event.target.value } : other)))} /></label>
                  <button className="icon-button on-dish" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${row.recipe.name} up`}><ArrowUp aria-hidden /></button>
                  <button className="icon-button on-dish" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`Move ${row.recipe.name} down`}><ArrowDown aria-hidden /></button>
                </div>
              </li>
            </ViewTransition>
          ))}
        </ol>
        <label className="field">Add a recipe to the end
          <select value="" onChange={(event) => add(event.target.value)}>
            <option value="">Choose a recipe</option>
            {recipes.map((recipe) => <option key={recipe.id} value={recipe.id}>{recipe.name}</option>)}
          </select>
        </label>
      </section>
      <div className="save-bar">
        <p className="error" role="alert">{error}</p>
        <button className="button" onClick={save} disabled={pending || rows.length === 0}>{pending ? 'Saving' : 'Save rotation'}</button>
      </div>
    </main>
  );
}
