import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { CONFIDENCE_LABELS, matchHref } from '@/lib/match-text';
import { getFoodData } from '@/services/foods';
import { listIngredientMatches } from '@/services/ingredient-foods';
import { ConfirmButton } from './confirm-button';

export const metadata: Metadata = { title: 'Match ingredients' };

export default async function MatchesPage() {
  await requireUser();
  const [sources, all] = await Promise.all([getFoodData(), listIngredientMatches()]);
  const toCheck = all.filter(({ match }) => match.status === 'suggested' || match.status === 'none');
  const done = all.filter(({ match }) => match.status === 'confirmed' || match.status === 'left_out');
  const list = (items: typeof all) => (
    <ul className="foods matches">
      {items.map(({ ingredientId, canned, name, match }) => (
        <li key={`${ingredientId}${canned}`}>
          <div>
            <Link href={matchHref(ingredientId, canned)}>{name}{canned && ', canned'}</Link>
            <small>{match.food?.name ?? (match.status === 'left_out' ? 'Left out of nutrition' : 'No food found. Choose one.')}</small>
            {match.confidence && <small>{CONFIDENCE_LABELS[match.confidence]}</small>}
          </div>
          {match.status === 'suggested' && match.confidence !== 'low' && (
            <ConfirmButton name={name} input={{ ingredientId, canned, foodId: match.food!.id, usdaFoodId: match.usdaFood?.id ?? null, weighedAs: match.weighedAs }} />
          )}
        </li>
      ))}
    </ul>
  );
  return (
    <main className="page">
      <header className="masthead">
        <h1>Match ingredients</h1>
        <Link className="icon-button" href="/settings" aria-label="Back to settings"><ArrowLeft aria-hidden /></Link>
      </header>
      {sources.length === 0 ? (
        <div className="empty"><h2>No food data yet</h2><p>Upload it in Settings first.</p><Link className="button" href="/settings">Open settings</Link></div>
      ) : all.length === 0 ? (
        <div className="empty"><h2>No ingredients yet</h2><p>Add ingredients to a recipe, then match them here.</p><Link className="button" href="/recipes">Open recipes</Link></div>
      ) : (
        <>
          <p className="muted">Each ingredient needs a food from the New Zealand database. Only the ones you confirm count towards nutrition.</p>
          {toCheck.length > 0 && <section className="match-group"><h2>{toCheck.length} to check</h2>{list(toCheck)}</section>}
          {done.length > 0 && <section className="match-group"><h2>{done.length} done</h2>{list(done)}</section>}
        </>
      )}
    </main>
  );
}
