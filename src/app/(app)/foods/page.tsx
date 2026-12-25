import { ArrowLeft, Search } from 'lucide-react';
import type { Metadata } from 'next';
import Form from 'next/form';
import Link from 'next/link';
import { FOOD_SOURCES } from '@/domain/nutrients';
import { requireUser } from '@/lib/auth';
import { getFoodData, searchFoods } from '@/services/foods';

export const metadata: Metadata = { title: 'Foods' };

export default async function FoodsPage({ searchParams }: PageProps<'/foods'>) {
  await requireUser();
  const { q } = await searchParams;
  const query = typeof q === 'string' ? q.trim().slice(0, 100) : '';
  const [sources, foods] = await Promise.all([getFoodData(), query ? searchFoods({ query, limit: 50 }) : []]);
  return (
    <main className="page">
      <header className="masthead">
        <h1>Foods</h1>
        <Link className="icon-button" href="/settings" aria-label="Back to settings"><ArrowLeft aria-hidden /></Link>
      </header>
      {sources.length === 0 ? (
        <div className="empty"><h2>No food data yet</h2><p>Upload it in Settings first.</p><Link className="button" href="/settings">Open settings</Link></div>
      ) : (
        <>
          <Form action="/foods" className="search" role="search">
            <Search aria-hidden />
            <input name="q" type="search" defaultValue={query} key={query} placeholder="Onion, beef mince, lentils" aria-label="Search foods" enterKeyHint="search" />
          </Form>
          {query && foods.length === 0 && <p>No foods match “{query}”. Try one word, such as the main ingredient.</p>}
          <ul className="foods">
            {foods.map((food) => <li key={food.id}><Link href={`/foods/${food.id}`}>{food.name}</Link><small>{food.foodGroup}, {food.sourceFoodId}</small></li>)}
          </ul>
          <p className="muted source-note">Source: {FOOD_SOURCES.nzfcd.citation}. Use of this data is subject to its <a href={FOOD_SOURCES.nzfcd.termsUrl} target="_blank" rel="noreferrer">terms of use</a>.</p>
        </>
      )}
    </main>
  );
}
