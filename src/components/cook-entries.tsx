'use client';
import { Pencil, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { setCookArchivedAction } from '@/app/actions';
import { formatDate } from '@/domain/dates';
import { dishStyle } from '@/lib/dish-style';
import type { Cook } from '@/services/cook-log';
import { RatingTag } from './rating';

export function CookEntries({ cooks, showRecipe = false }: { cooks: Cook[]; showRecipe?: boolean }) {
  const [removed, setRemoved] = useState<Cook | null>(null);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const setArchived = (cook: Cook, archived: boolean) => start(async () => {
    const result = await setCookArchivedAction(cook.id, archived).catch(() => ({ error: 'Couldn’t reach the server. Try again.' }));
    setError(result?.error ?? '');
    if (!result) setRemoved(archived ? cook : null);
  });

  return (
    <>
      <div role="status" className="undo-slot">
        {removed && <p className="undo">Removed the {removed.recipeName} cook.<button className="text-link" disabled={pending} onClick={() => setArchived(removed, false)}>Undo</button></p>}
      </div>
      <p className="error" role="alert">{error}</p>
      <ul className="cooks">
        {cooks.map((cook) => {
          const date = cook.cookedOn ? formatDate(cook.cookedOn) : cook.dateNote;
          return (
            <li key={cook.id} style={dishStyle(cook.colour)}>
              {showRecipe && <Link className="cook-dish" href={`/recipes/${cook.recipeId}`}>{cook.recipeName}</Link>}
              <p className="cook-facts"><strong>{date}</strong>{cook.rating && <RatingTag rating={cook.rating} />}{cook.portions && <span>{cook.portions} {cook.portions === 1 ? 'portion' : 'portions'}</span>}</p>
              {cook.notes && <p className="cook-notes">{cook.notes}</p>}
              <div className="cook-actions">
                <Link className="icon-button" href={`/recipes/${cook.recipeId}/log/${cook.id}`} aria-label={`Edit ${cook.recipeName}, ${date}`}><Pencil aria-hidden /></Link>
                <button className="icon-button" disabled={pending} onClick={() => setArchived(cook, true)} aria-label={`Remove ${cook.recipeName}, ${date}`}><Trash2 aria-hidden /></button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
