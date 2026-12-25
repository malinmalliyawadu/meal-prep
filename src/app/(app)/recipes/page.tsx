import { Plus, Search, Settings2 } from 'lucide-react';
import type { Metadata } from 'next';
import Form from 'next/form';
import Link from 'next/link';
import { ViewTransition } from 'react';
import { Tabs } from '@/components/tabs';
import { describeCooks, RATING_LABELS } from '@/domain/cooks';
import { requireUser } from '@/lib/auth';
import { dishStyle } from '@/lib/dish-style';
import { searchRecipes } from '@/services/recipes';

export const metadata: Metadata = { title: 'Recipes' };

export default async function RecipesPage({ searchParams }: PageProps<'/recipes'>) {
  await requireUser();
  const params = await searchParams;
  const text = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 40) : '');
  const [query, tag, archived] = [text(params.q), text(params.tag), params.archived === '1'];
  const [recipes, all] = await Promise.all([searchRecipes({ query, tag: tag || undefined, archived }), searchRecipes({ archived })]);
  const tags = [...new Set(all.flatMap((recipe) => recipe.tags))].sort();
  const link = (next: { tag?: string }) => {
    const search = new URLSearchParams({ ...(query && { q: query }), ...(next.tag && { tag: next.tag }), ...(archived && { archived: '1' }) });
    return `/recipes${search.size ? `?${search}` : ''}` as const;
  };

  return (
    <main className="page tabbed">
      <header className="masthead">
        <h1>{archived ? 'Archived' : 'Recipes'}</h1>
        <nav>
          <Link className="icon-button" href="/settings" aria-label="Settings"><Settings2 aria-hidden /></Link>
          <Link className="icon-button filled" href="/recipes/new" aria-label="Add a recipe"><Plus aria-hidden /></Link>
        </nav>
      </header>
      <Form action="/recipes" className="search" role="search">
        <Search aria-hidden />
        <input name="q" type="search" defaultValue={query} key={query} placeholder="Name, tag or ingredient" aria-label="Search recipes" enterKeyHint="search" />
        {tag && <input type="hidden" name="tag" value={tag} />}
        {archived && <input type="hidden" name="archived" value="1" />}
      </Form>
      {tags.length > 0 && (
        <nav className="chips" aria-label="Filter by tag">
          {tags.map((name) => <Link key={name} className="chip" href={link({ tag: name === tag ? undefined : name })} aria-current={name === tag || undefined}>{name}</Link>)}
        </nav>
      )}
      {recipes.length > 0 ? (
        <ul className="lids">
          {recipes.map((recipe) => (
            <li key={recipe.id}>
              <ViewTransition name={`dish-${recipe.id}`} share="dish" default="none">
                <Link className="lid" href={`/recipes/${recipe.id}`} style={dishStyle(recipe.colour)}>
                  <h2>{recipe.name}</h2>
                  <p>
                    {recipe.status === 'draft' && <span>Draft to review</span>}
                    {recipe.ingredientCount === 0 ? <span>Needs ingredients</span> : null}
                    {recipe.timesMade > 0 && <span>{describeCooks(recipe)}</span>}
                    {recipe.lastRating && <span>Rated {RATING_LABELS[recipe.lastRating].toLowerCase()}</span>}
                    {recipe.proteinPerPortion !== null && <span>About {Math.round(recipe.proteinPerPortion)} g protein (estimate)</span>}
                  </p>
                </Link>
              </ViewTransition>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty">
          <h2>{query || tag ? 'Nothing matches that' : archived ? 'Nothing archived' : 'No recipes yet'}</h2>
          {query || tag ? <Link className="button" href={archived ? '/recipes?archived=1' : '/recipes'}>Clear search</Link>
            : archived ? <Link className="button" href="/recipes">Back to recipes</Link> : <Link className="button" href="/recipes/new">Add your first recipe</Link>}
        </div>
      )}
      <Tabs current="/recipes" />
    </main>
  );
}
