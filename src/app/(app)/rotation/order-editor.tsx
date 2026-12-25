'use client';
import { ArrowDown, ArrowUp, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { startTransition, useRef, useState, useTransition, ViewTransition } from 'react';
import { updateRotationAction } from '@/app/actions';
import { DEFAULT_PORTIONS, MAX_PORTIONS, type Colour } from '@/domain/constants';
import { formatDate } from '@/domain/dates';
import { dishStyle } from '@/lib/dish-style';
import type { Rotation } from '@/services/rotation';

type Dish = { id: string; name: string; colour: Colour };
type Row = { key: string; slotId?: string; recipe: Dish; portions: string };

export function OrderEditor({ rotation, recipes }: { rotation: Rotation; recipes: Dish[] }) {
  const [rows, setRows] = useState<Row[]>(() => rotation.order.map(({ slotId, recipe, portions }) => ({ key: slotId, slotId, recipe, portions: String(portions) })));
  const [current, setCurrent] = useState(rotation.currentSlotId);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const added = useRef(0);
  const waiting = rotation.startsOn !== null;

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
    if (rows.length === 0) setCurrent(key);
  };
  const save = () => start(async () => {
    const moved = current !== rotation.currentSlotId;
    const result = await updateRotationAction({
      action: 'set_order',
      slots: rows.map(({ slotId, recipe, portions }) => ({ ...(slotId && { slotId }), recipeId: recipe.id, portions: Number(portions) })),
      ...(moved && { thisWeek: rows.findIndex((row) => row.key === current) + 1 }),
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
        <p className="muted">One batch a week, from top to bottom, then back to the start. Reordering never changes this week’s batch.</p>
        {rows.length > 0 && (
          <label className="field">This week’s batch
            <select value={waiting && current === rotation.currentSlotId ? '' : current ?? ''} onChange={(event) => setCurrent(event.target.value || rotation.currentSlotId)}>
              {waiting && <option value="">Nothing until {formatDate(rotation.startsOn!)}</option>}
              {rows.map((row, i) => (waiting && row.key === rotation.currentSlotId ? null : <option key={row.key} value={row.key}>{i + 1}. {row.recipe.name}</option>))}
            </select>
          </label>
        )}
      </section>
      <section>
        <ol className="order">
          {rows.map((row, i) => (
            <ViewTransition key={row.key}>
              <li style={dishStyle(row.recipe.colour)}>
                <h2>{row.recipe.name}</h2>
                <button className="icon-button on-dish" onClick={() => change((all) => all.filter((other) => other.key !== row.key))} disabled={row.key === current} aria-label={row.key === current ? `${row.recipe.name} is the current batch, so it can’t be removed` : `Remove ${row.recipe.name}`}><Trash2 aria-hidden /></button>
                {row.key === current && <p>{waiting && current === rotation.currentSlotId ? 'Up first' : 'This week'}</p>}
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
