import { ArrowLeft, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate } from '@/domain/dates';
import { MEAL_LABELS, MEALS } from '@/domain/meals';
import { requireUser } from '@/lib/auth';
import { dishStyle } from '@/lib/dish-style';
import { getMealPlan, listBatches, type Batch } from '@/services/batches';
import { PortionsLeft } from './portions-left';

export const metadata: Metadata = { title: 'Batches' };

export default async function BatchesPage() {
  await requireUser();
  const [plan, all] = await Promise.all([getMealPlan({ days: 1 }), listBatches({ finished: true })]);
  const finished = all.filter(({ left }) => left === 0).reverse().slice(0, 10);
  const uses = (id: string) => MEALS.flatMap((meal) => [...(plan[meal].current?.id === id ? [`${MEAL_LABELS[meal]} now`] : []), ...(plan[meal].next?.id === id ? [`${MEAL_LABELS[meal]} next`] : [])]).join(', ');
  const list = (batches: Batch[]) => (
    <ul className="batches">
      {batches.map((batch) => (
        <li key={batch.id} style={dishStyle(batch.recipe.colour)}>
          <h3><Link href={`/recipes/${batch.recipe.id}`}>{batch.recipe.name}</Link></h3>
          <p>{batch.leftovers ? 'Leftovers' : batch.cookedOn ? `Cooked on ${formatDate(batch.cookedOn)}, made ${batch.made}` : `Made ${batch.made}`}{uses(batch.id) && `. ${uses(batch.id)}`}</p>
          <PortionsLeft key={batch.left} id={batch.id} name={batch.recipe.name} left={batch.left} />
        </li>
      ))}
    </ul>
  );
  return (
    <main className="page form">
      <header className="masthead">
        <h1>Batches</h1>
        <Link className="icon-button" href="/" aria-label="Back to today"><ArrowLeft aria-hidden /></Link>
      </header>
      <section>
        {plan.batches.length > 0 ? list(plan.batches) : <p>No portions left. Log a cook from its recipe, or add leftovers.</p>}
        <Link className="button quiet" href="/batches/new"><Plus aria-hidden />Add leftovers</Link>
      </section>
      {finished.length > 0 && <section><h2>Finished</h2>{list(finished)}</section>}
    </main>
  );
}
