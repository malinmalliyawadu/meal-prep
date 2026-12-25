import { X } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { addDays, formatWeek, weekStart } from '@/domain/dates';
import { requireUser } from '@/lib/auth';
import { searchRecipes } from '@/services/recipes';
import { getRotation } from '@/services/rotation';
import { SwapChoices } from './swap-choices';

export const metadata: Metadata = { title: 'Swap a batch' };

export default async function SwapPage({ searchParams }: PageProps<'/rotation/swap'>) {
  await requireUser();
  const wanted = (await searchParams).week;
  const [rotation, recipes] = await Promise.all([getRotation({ weeks: 3 }), searchRecipes({ status: 'active' })]);
  const index = rotation.weeks.slice(0, 2).findIndex((week) => typeof wanted === 'string' && /^\d{4}-\d\d-\d\d$/.test(wanted) && !Number.isNaN(Date.parse(wanted)) && week.weekStart === weekStart(wanted));
  const week = rotation.weeks[index];
  if (!week?.recipe) redirect('/');
  const following = rotation.weeks[index + 1]?.recipe;
  return (
    <main className="page">
      <header className="masthead">
        <h1>Cook something else</h1>
        <Link className="icon-button" href="/" aria-label="Cancel"><X aria-hidden /></Link>
      </header>
      <p className="muted">For {formatWeek(week.weekStart)}, instead of {week.recipe.name}. The rest of the rotation stays the same.</p>
      <SwapChoices week={week.weekStart}
        trade={following && following.id !== week.recipe.id ? { name: following.name, dates: formatWeek(addDays(week.weekStart, 7)) } : null}
        recipes={recipes.filter((recipe) => recipe.id !== week.recipe?.id).map(({ id, name, colour }) => ({ id, name, colour }))} />
    </main>
  );
}
