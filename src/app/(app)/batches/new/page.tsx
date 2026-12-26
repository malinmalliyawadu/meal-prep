import { X } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { getMealPlan } from '@/services/batches';
import { searchRecipes } from '@/services/recipes';
import { LeftoversForm } from './leftovers-form';

export const metadata: Metadata = { title: 'Add leftovers' };

export default async function NewLeftoversPage() {
  await requireUser();
  const [recipes, plan] = await Promise.all([searchRecipes({}), getMealPlan({ days: 1 })]);
  return (
    <main className="page form">
      <header className="masthead">
        <h1>Add leftovers</h1>
        <Link className="icon-button" href="/batches" aria-label="Cancel"><X aria-hidden /></Link>
      </header>
      <p className="muted">For food you’ve already cooked. It isn’t added to the cook log.</p>
      <LeftoversForm recipes={recipes.map(({ id, name }) => ({ id, name }))} current={{ lunch: plan.lunch.current?.recipe.name ?? null, dinner: plan.dinner.current?.recipe.name ?? null }} />
    </main>
  );
}
