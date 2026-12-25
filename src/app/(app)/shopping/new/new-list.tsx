'use client';
import { Check, Minus, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { createShoppingListAction } from '@/app/actions';
import { DEFAULT_PORTIONS, MAX_PORTIONS, type Colour } from '@/domain/constants';
import { dishStyle } from '@/lib/dish-style';

type Choice = { id: string; name: string; colour: Colour; ready: boolean; plan: { portions: number; when: string } | null };

export function NewList({ choices, suggested, hasLists }: { choices: Choice[]; suggested: string | null; hasLists: boolean }) {
  const usual = (id: string) => choices.find((choice) => choice.id === id)?.plan?.portions ?? DEFAULT_PORTIONS;
  const [chosen, setChosen] = useState<Record<string, number>>(() => (suggested ? { [suggested]: usual(suggested) } : {}));
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const count = Object.keys(chosen).length;

  const toggle = (id: string) => setChosen(({ [id]: was, ...rest }) => (was ? rest : { ...rest, [id]: usual(id) }));
  const setPortions = (id: string, portions: number) => setChosen((all) => ({ ...all, [id]: Math.min(MAX_PORTIONS, Math.max(1, portions)) }));
  const create = () => start(async () => {
    const result = await createShoppingListAction({ batches: choices.filter(({ id }) => chosen[id]).map(({ id }) => ({ recipeId: id, portions: chosen[id]! })) }).catch((problem) => {
      if (problem?.digest?.startsWith('NEXT_')) throw problem; // Next uses this to redirect
      return { error: 'Couldn’t reach the server. Your choices are still here, so try again.' };
    });
    setError(result?.error ?? '');
  });

  return (
    <>
      <header className="masthead">
        <h1>What are you cooking?</h1>
        {hasLists && <Link className="icon-button" href="/shopping" aria-label="Cancel"><X aria-hidden /></Link>}
      </header>
      {choices.length === 0 && <div className="empty"><h2>No recipes yet</h2><Link className="button" href="/recipes/new">Add a recipe</Link></div>}
      <ul className="picks">
        {choices.map(({ id, name, colour, ready, plan }) => {
          const portions = chosen[id];
          return (
            <li key={id} style={portions ? dishStyle(colour) : undefined} data-chosen={portions ? true : undefined}>
              {ready ? (
                <button className="pick" aria-pressed={portions !== undefined} onClick={() => toggle(id)}>
                  <span className="tick" style={dishStyle(colour)}>{portions && <Check aria-hidden />}</span>
                  <span><strong>{name}</strong>{plan?.when}</span>
                </button>
              ) : (
                <div className="pick">
                  <span className="tick" style={dishStyle(colour)} />
                  <span><strong>{name}</strong><Link href={`/recipes/${id}/edit`}>Add ingredients to shop for this</Link></span>
                </div>
              )}
              {portions && (
                <div className="pick-portions">
                  <button className="icon-button on-dish" onClick={() => setPortions(id, portions - 1)} disabled={portions === 1} aria-label={`Fewer portions of ${name}`}><Minus aria-hidden /></button>
                  <p aria-live="polite">{portions} {portions === 1 ? 'portion' : 'portions'}</p>
                  <button className="icon-button on-dish" onClick={() => setPortions(id, portions + 1)} disabled={portions === MAX_PORTIONS} aria-label={`More portions of ${name}`}><Plus aria-hidden /></button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="error" role="alert">{error}</p>
      {choices.some((choice) => choice.ready) && (
        <button className="button make-list" disabled={pending || count === 0} onClick={create}>
          {pending ? 'Making the list' : count === 0 ? 'Choose at least one' : `Make list for ${count} ${count === 1 ? 'batch' : 'batches'}`}
        </button>
      )}
    </>
  );
}
