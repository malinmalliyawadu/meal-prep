import { ArrowLeft, Search } from 'lucide-react';
import type { Metadata } from 'next';
import Form from 'next/form';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import type { WeightUnit } from '@/domain/food-weight';
import { formatAmount } from '@/domain/units';
import { requireUser } from '@/lib/auth';
import { showGrams } from '@/lib/match-text';
import { ServiceError } from '@/services/errors';
import { getFoodData, searchFoods } from '@/services/foods';
import { getIngredientMatch } from '@/services/ingredient-foods';
import { MatchForm } from './match-form';
import { WeightForm } from './weight-form';

export const metadata: Metadata = { title: 'Match an ingredient' };

export default async function MatchPage({ params, searchParams }: PageProps<'/foods/match/[id]'>) {
  await requireUser();
  const { canned: cannedText, recipe, q } = await searchParams;
  const canned = cannedText === '1';
  const recipeId = z.uuid().safeParse(recipe).data;
  const query = typeof q === 'string' ? q.trim().slice(0, 100) : '';
  const [item, sources, results] = await Promise.all([
    getIngredientMatch({ ingredientId: (await params).id, canned }).catch((error: unknown) => {
      if (error instanceof ServiceError && error.code === 'not_found') notFound();
      throw error;
    }),
    getFoodData(), query ? searchFoods({ query, limit: 20 }) : [],
  ]);
  const { match, name, uses } = item;
  const units = [...new Set<WeightUnit>([...uses.flatMap(({ unit, quantity }) => (quantity === null || unit === 'g' ? [] : [unit ?? 'each' as const])), ...item.weights.map(({ unit }) => unit)])];
  const back = recipeId ? `/recipes/${recipeId}/amounts` as const : '/foods/match' as const;
  return (
    <main className="page">
      <header className="masthead">
        <h1 className="food-name">{name}{canned && ', canned'}</h1>
        <Link className="icon-button" href={back} aria-label="Back"><ArrowLeft aria-hidden /></Link>
      </header>
      {sources.length === 0 ? (
        <div className="empty"><h2>No food data yet</h2><p>Upload it in Settings first.</p><Link className="button" href="/settings">Open settings</Link></div>
      ) : (
        <>
          <Form action="" className="search" role="search" scroll={false}>
            <Search aria-hidden />
            {canned && <input type="hidden" name="canned" value="1" />}
            {recipeId && <input type="hidden" name="recipe" value={recipeId} />}
            <input name="q" type="search" defaultValue={query} key={query} placeholder="Search for another food" aria-label="Search for another food" enterKeyHint="search" />
          </Form>
          {query && results.length === 0 && <p>No foods match “{query}”. Try one word, such as the main ingredient.</p>}
          <MatchForm key={query} ingredientId={item.ingredientId} canned={canned} goTo={recipeId ? { recipeId } : 'matches'} match={match}
            found={query ? results.map((food) => ({ food, confidence: null })) : item.suggestions} usdaFoods={item.usdaSuggestions.map(({ food }) => food)} />
          <section className="match-group">
            <h2>Amounts in your recipes</h2>
            <ul className="foods">
              {uses.map((use) => (
                <li key={use.id}>
                  <Link href={`/recipes/${use.recipeId}/amounts`}>{use.recipeName}</Link>
                  <small>{formatAmount(use) || 'No amount'}{use.weight && use.weight.grams !== null && `, ${showGrams(use.weight.grams)}${use.weight.guess ? ' (a guess)' : ''}`}</small>
                  {use.weight && <small>{use.weight.from}</small>}
                  {use.warning && <small className="error">{use.warning}</small>}
                </li>
              ))}
            </ul>
          </section>
          {units.length > 0 && (
            <section className="match-group">
              <h2>Your own weights</h2>
              <p className="muted">Weigh the part you eat. Your weight is used in place of the database’s, in every recipe.</p>
              {units.map((unit) => <WeightForm key={unit} ingredientId={item.ingredientId} unit={unit} saved={item.weights.find((weight) => weight.unit === unit) ?? null} />)}
            </section>
          )}
          <p className="muted source-note">Sources: {sources.map((source) => source.citation).join('. ')}.</p>
        </>
      )}
    </main>
  );
}
