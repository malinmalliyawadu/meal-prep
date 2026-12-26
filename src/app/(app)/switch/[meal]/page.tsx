import { X } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MEAL_LABELS, MEALS } from '@/domain/meals';
import { requireUser } from '@/lib/auth';
import { getMealPlan } from '@/services/batches';
import { SwitchChoices } from './switch-choices';

export const metadata: Metadata = { title: 'Switch batch' };

export default async function SwitchPage({ params }: PageProps<'/switch/[meal]'>) {
  await requireUser();
  const wanted = (await params).meal;
  const meal = MEALS.find((value) => value === wanted);
  if (!meal) notFound();
  const plan = await getMealPlan({ days: 1 });
  const { status, batch, current, next } = plan[meal];
  return (
    <main className="page">
      <header className="masthead">
        <h1>Switch {MEAL_LABELS[meal].toLowerCase()}</h1>
        <Link className="icon-button" href="/" aria-label="Cancel"><X aria-hidden /></Link>
      </header>
      <SwitchChoices meal={meal} today={plan.today} marked={status !== 'planned' && status !== 'no_batch'} todays={batch?.id ?? null} currentId={current?.id ?? null} nextId={next?.id ?? null}
        batches={plan.batches.map(({ id, recipe, left }) => ({ id, name: recipe.name, colour: recipe.colour, left }))} suggestion={plan.nextRecipe?.recipe ?? null} />
    </main>
  );
}
