import { ArrowLeft, Search } from 'lucide-react';
import type { Metadata } from 'next';
import Form from 'next/form';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { listMeasures } from '@/services/diet';
import { getFood, searchFoods } from '@/services/foods';
import { suggestNzFoods, suggestUsdaFoods } from '@/services/ingredient-foods';
import { ServiceError } from '@/services/errors';
import { FoodForm } from '../food-form';

export const metadata: Metadata = { title: 'Add a regular food' };

export default async function NewRegularFoodPage({ searchParams }: PageProps<'/diet/foods/new'>) {
  await requireUser();
  const params = await searchParams;
  const query = typeof params.q === 'string' ? params.q.trim().slice(0, 100) : '';
  if (typeof params.food === 'string') {
    const food = await getFood(params.food).catch((error: unknown) => { if (error instanceof ServiceError) notFound(); throw error; });
    const usda = await suggestUsdaFoods(query || food.name, food.name);
    return (
      <main className="page form">
        <header className="masthead"><h1 className="food-name">{food.name}</h1><Link className="icon-button" href={{ pathname: '/diet/foods/new', query: { q: query } }} aria-label="Back to the search"><ArrowLeft aria-hidden /></Link></header>
        <FoodForm foodId={food.id} saved={null} measures={await listMeasures(food.id, usda.best?.id ?? null)} usdaFoods={usda.foods} usdaFoodId={usda.best?.id ?? null} />
      </main>
    );
  }
  const [likely, matches] = query ? await Promise.all([suggestNzFoods(query), searchFoods({ query, limit: 40 })]) : [[], []];
  const found = [...new Map([...likely, ...matches].map((food) => [food.id, food])).values()];
  return (
    <main className="page">
      <header className="masthead"><h1>Add a food</h1><Link className="icon-button" href="/diet" aria-label="Back to the rest of your diet"><ArrowLeft aria-hidden /></Link></header>
      <Form action="/diet/foods/new" className="search" role="search">
        <Search aria-hidden />
        <input name="q" type="search" defaultValue={query} key={query} placeholder="Milk, egg, banana" aria-label="Search foods" enterKeyHint="search" />
      </Form>
      {!query && <p className="muted">Choose it as you eat it, such as cooked rice rather than dry.</p>}
      {query && found.length === 0 && <p>No foods match “{query}”. Try one word, such as the main ingredient.</p>}
      <ul className="foods">
        {found.map((food) => <li key={food.id}><Link href={{ pathname: '/diet/foods/new', query: { q: query, food: food.id } }}>{food.name}</Link><small>{food.foodGroup}, {food.sourceFoodId}</small></li>)}
      </ul>
    </main>
  );
}
