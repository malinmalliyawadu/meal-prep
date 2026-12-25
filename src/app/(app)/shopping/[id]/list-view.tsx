'use client';
import { Check, Copy, History, Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { updateShoppingListAction } from '@/app/actions';
import { formatToBuy, groupItems, listAsText } from '@/domain/shopping';
import { dishStyle } from '@/lib/dish-style';
import type { ListChanges, ShoppingList } from '@/services/shopping';
import { useTicks } from './use-ticks';

export function ListView({ list }: { list: ShoppingList }) {
  const { items, waiting, error: tickError, toggle } = useTicks(list.id, list.items);
  const [editing, setEditing] = useState(false);
  const [removed, setRemoved] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [fallback, setFallback] = useState('');
  const [slow, setSlow] = useState(false);
  const [pending, start] = useTransition();
  const addForm = useRef<HTMLFormElement>(null);
  const left = items.filter((item) => !item.ticked).length;
  const archived = list.archivedAt !== null;

  // Only mention signal when a tick has been waiting a moment, not on every tap.
  useEffect(() => {
    if (!waiting) return setSlow(false);
    const timer = setTimeout(() => setSlow(true), 2500);
    return () => clearTimeout(timer);
  }, [waiting]);

  const run = (change: ListChanges, done?: () => void, goTo?: '/shopping') => start(async () => {
    const result = await updateShoppingListAction(list.id, change, goTo).catch((problem) => {
      if (problem?.digest?.startsWith('NEXT_')) throw problem; // Next uses this to redirect
      return { error: 'Couldn’t reach the server. Try again when you have signal.' };
    });
    setError(result?.error ?? '');
    if (!result) done?.();
  });
  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name')).trim();
    if (name) run({ add: [{ name }] }, () => addForm.current?.reset());
  };
  const copy = async () => {
    const text = listAsText(list.name, items);
    try {
      await navigator.clipboard.writeText(text);
      setFallback('');
      setCopied(left ? `Copied the ${left} left to get.` : 'Copied.');
      setTimeout(() => setCopied(''), 4000);
    } catch {
      setFallback(text);
    }
  };

  return (
    <>
      <header className="masthead">
        <h1>{left === 0 && items.length ? 'All done' : `${left} to get`}</h1>
        <nav>
          <Link className="icon-button" href="/shopping/all" aria-label="All lists"><History aria-hidden /></Link>
          <button className="icon-button" onClick={copy} aria-label="Copy as text"><Copy aria-hidden /></button>
          <Link className="icon-button filled" href="/shopping/new" aria-label="New list"><Plus aria-hidden /></Link>
        </nav>
      </header>
      <ul className="shop-batches">
        {list.batches.map((batch, i) => <li key={i}><Link href={`/recipes/${batch.recipeId}?portions=${batch.portions}`} style={dishStyle(batch.colour)}>{batch.name}<span>{batch.portions}</span></Link></li>)}
      </ul>
      <div role="status">
        {copied && <p className="undo">{copied}</p>}
        {slow && <p className="undo">{waiting} {waiting === 1 ? 'tick' : 'ticks'} saved on this phone, waiting for signal.</p>}
        {removed && <p className="undo">Removed {removed.name}.<button className="text-link" disabled={pending} onClick={() => run({ restore: [removed.id] }, () => setRemoved(null))}>Undo</button></p>}
      </div>
      {(error || tickError) && <p className="error" role="alert">{error || tickError}</p>}
      {fallback && <label className="field">This browser blocked copying. Select the text below instead.<textarea readOnly value={fallback} rows={8} onFocus={(event) => event.target.select()} /></label>}

      {groupItems(items).map((group) => (
        <section key={group.key} className="aisle">
          <h2>{group.label}</h2>
          <ul>
            {group.items.map((item) => (
              <li key={item.id}>
                <label className="shop-item">
                  <input type="checkbox" checked={item.ticked} onChange={(event) => toggle(item.id, event.target.checked)} />
                  <span className="tick" aria-hidden>{item.ticked && <Check />}</span>
                  <span className="shop-name">{item.name}</span>
                  <span className="shop-amount">{formatToBuy(item)}</span>
                </label>
                {editing ? <button className="icon-button" disabled={pending} onClick={() => run({ remove: [item.id] }, () => setRemoved(item))} aria-label={`Remove ${item.name}`}><Trash2 aria-hidden /></button>
                  : item.checkAtHome && !item.ticked && <button className="need" disabled={pending} onClick={() => run({ need: [item.id] })} aria-label={`Need to buy ${item.name}`}>Need it</button>}
              </li>
            ))}
          </ul>
        </section>
      ))}

      <form ref={addForm} className="add-item" onSubmit={add}>
        <input name="name" aria-label="Add something else" placeholder="Add something else" maxLength={200} autoComplete="off" enterKeyHint="done" required />
        <button className="icon-button filled" disabled={pending} aria-label="Add to list"><Plus aria-hidden /></button>
      </form>
      <footer className="shop-foot">
        <button className="button quiet" onClick={() => setEditing((now) => !now)} aria-pressed={editing}><Pencil aria-hidden />{editing ? 'Done editing' : 'Remove items'}</button>
        <button className="button quiet" disabled={pending || waiting > 0} onClick={() => run({ archived: !archived }, undefined, archived ? undefined : '/shopping')}><Check aria-hidden />{archived ? 'Use this list again' : 'Finish this list'}</button>
      </footer>
    </>
  );
}
