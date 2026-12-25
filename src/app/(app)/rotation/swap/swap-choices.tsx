'use client';
import { Repeat2 } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { updateRotationAction } from '@/app/actions';
import type { Colour } from '@/domain/constants';
import { dishStyle } from '@/lib/dish-style';
import type { RotationChange } from '@/services/rotation';

type Props = { week: string; trade: { name: string; dates: string } | null; recipes: { id: string; name: string; colour: Colour }[] };

export function SwapChoices({ week, trade, recipes }: Props) {
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const run = (change: RotationChange) => start(async () => {
    const result = await updateRotationAction(change, '/').catch((problem) => {
      if (problem?.digest?.startsWith('NEXT_')) throw problem; // Next uses this to redirect
      return { error: 'Couldn’t reach the server. Try again.' };
    });
    setError(result?.error ?? '');
  });
  return (
    <>
      <p className="error" role="alert">{error}</p>
      {trade && (
        <button className="trade" disabled={pending} onClick={() => run({ action: 'swap_with_next_week', week })}>
          <Repeat2 aria-hidden /><span><strong>Trade with {trade.name}</strong>Both still get cooked. This one moves to {trade.dates}.</span>
        </button>
      )}
      {recipes.length > 0 ? (
        <ul className="lids">
          {recipes.map((recipe) => (
            <li key={recipe.id}><button className="lid" style={dishStyle(recipe.colour)} disabled={pending} onClick={() => run({ action: 'swap', week, recipeId: recipe.id })}><span className="lid-name">{recipe.name}</span></button></li>
          ))}
        </ul>
      ) : <div className="empty"><h2>No other recipes yet</h2><Link className="button" href="/recipes/new">Add a recipe</Link></div>}
    </>
  );
}
