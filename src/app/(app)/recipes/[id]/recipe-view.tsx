'use client';
import { ArrowLeft, ChefHat, ExternalLink, Minus, NotebookPen, Pencil, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState, ViewTransition, type ReactNode } from 'react';
import { CookEntries } from '@/components/cook-entries';
import { Container } from '@/components/containers';
import { IngredientList } from '@/components/ingredient-list';
import { MAX_PORTIONS } from '@/domain/constants';
import { describeCooks } from '@/domain/cooks';
import { describeProtein } from '@/domain/protein';
import { dishStyle } from '@/lib/dish-style';
import type { Cook } from '@/services/cook-log';
import type { Recipe } from '@/services/recipes';
import { ApproveButton } from './approve-button';
import { ArchiveButton } from './archive-button';

export function RecipeView({ recipe, cooks, startPortions, nutrition }: { recipe: Recipe; nutrition: ReactNode; cooks: Cook[]; startPortions: number }) {
  const [portions, setPortions] = useState(startPortions);
  const change = (next: number) => {
    const safe = Math.min(MAX_PORTIONS, Math.max(1, next));
    setPortions(safe);
    window.history.replaceState(null, '', `?portions=${safe}`);
  };
  const host = recipe.sourceUrl && new URL(recipe.sourceUrl).hostname.replace(/^www\./, '');
  const protein = describeProtein(recipe.proteinPerPortion);
  const edit = `/recipes/${recipe.id}/edit` as const;

  return (
    <main className="recipe" style={dishStyle(recipe.colour)}>
      <ViewTransition name={`dish-${recipe.id}`} share="dish" default="none">
        <header className="hero">
          <nav className="hero-bar">
            <Link className="icon-button on-dish" href="/recipes" aria-label="All recipes"><ArrowLeft aria-hidden /></Link>
            <Link className="icon-button on-dish" href={edit} aria-label="Edit recipe"><Pencil aria-hidden /></Link>
          </nav>
          <div className="hero-title">
            <h1>{recipe.name}</h1>
            <p>{describeCooks(recipe)}</p>
          </div>
          {(recipe.archivedAt || recipe.status === 'draft') && <p className="hero-note">{recipe.archivedAt ? 'Archived' : 'Draft. Check it against the original, then mark it ready.'}</p>}
          <section className="portions" aria-label="Portions">
            <div className="containers">
              {Array.from({ length: portions }, (_, i) => <Container key={i} />)}
              {portions < MAX_PORTIONS && <button className="container-add" onClick={() => change(portions + 1)} aria-label="Add a portion"><Plus aria-hidden /></button>}
            </div>
            <div className="portion-count">
              <button className="icon-button on-dish" onClick={() => change(portions - 1)} disabled={portions === 1} aria-label="Remove a portion"><Minus aria-hidden /></button>
              <p aria-live="polite"><strong>{portions}</strong> {portions === 1 ? 'portion' : 'portions'}</p>
            </div>
          </section>
        </header>
      </ViewTransition>

      {recipe.status === 'draft' && !recipe.archivedAt && <ApproveButton id={recipe.id} edit={edit} />}
      <div className="recipe-body">
        <section className="recipe-side">
          <h2>Ingredients</h2>
          {recipe.ingredients.length ? <IngredientList recipe={recipe} portions={portions} /> : (
            <div className="todo">
              <p>{host ? `None yet. Read them from ${host}, or paste them in.` : 'None yet.'}</p>
              <Link className="button" href={`/recipes/import?recipe=${recipe.id}`}>Import ingredients</Link>
              <Link className="text-link" href={edit}>Type them in</Link>
            </div>
          )}
          {recipe.ingredients.length > 0 && <Link className="text-link" href={`/recipes/${recipe.id}/amounts`}>Foods and weights</Link>}
          {protein && <p className="protein"><strong>About {Math.round(recipe.proteinPerPortion!)} g protein a portion (estimate).</strong> {protein}.</p>}
        </section>
        <section className="recipe-main">
          {recipe.tweaks && <div className="tweaks"><h2>My tweaks</h2><p>{recipe.tweaks}</p></div>}
          <h2>Method</h2>
          {recipe.steps.length ? <ol className="steps">{recipe.steps.map((step, i) => <li key={i}>{step}</li>)}</ol> : <p className="muted">No steps yet.</p>}
          {nutrition}
          <div className="recipe-log" id="cook-log">
            <h2>Cook log</h2>
            <CookEntries cooks={cooks} />
            {cooks.length === 0 && <p className="muted">Not made yet.</p>}
          </div>
          <footer className="recipe-foot">
            {recipe.sourceUrl && <a className="text-link" href={recipe.sourceUrl} target="_blank" rel="noreferrer">Original on {host}<ExternalLink aria-hidden /></a>}
            {recipe.tags.length > 0 && <div className="chips">{recipe.tags.map((tag) => <Link className="chip" key={tag} href={`/recipes?tag=${encodeURIComponent(tag)}`}>{tag}</Link>)}</div>}
            <ArchiveButton id={recipe.id} archived={recipe.archivedAt !== null} />
          </footer>
        </section>
      </div>
      <div className="cook-bar">
        {recipe.steps.length > 0 && <Link className="button dish" href={`/recipes/${recipe.id}/cook?portions=${portions}`}><ChefHat aria-hidden />Start cooking</Link>}
        <Link className={recipe.steps.length ? 'button quiet' : 'button dish'} href={`/recipes/${recipe.id}/log?portions=${portions}`}><NotebookPen aria-hidden />{recipe.steps.length ? 'Log' : 'Log a cook'}</Link>
      </div>
    </main>
  );
}
