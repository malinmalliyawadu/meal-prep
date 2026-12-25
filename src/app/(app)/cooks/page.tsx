import type { Metadata } from 'next';
import Link from 'next/link';
import { CookEntries } from '@/components/cook-entries';
import { Tabs } from '@/components/tabs';
import { RATINGS } from '@/domain/constants';
import { RATING_LABELS } from '@/domain/cooks';
import { requireUser } from '@/lib/auth';
import { getCookLog } from '@/services/cook-log';

export const metadata: Metadata = { title: 'Cook log' };

export default async function CookLogPage({ searchParams }: PageProps<'/cooks'>) {
  await requireUser();
  const wanted = (await searchParams).rating;
  const rating = RATINGS.find((value) => value === wanted);
  const cooks = await getCookLog({ rating, limit: 500 });
  return (
    <main className="page tabbed">
      <header className="masthead"><h1>Cook log</h1></header>
      <nav className="chips" aria-label="Filter by rating">
        {RATINGS.map((value) => <Link key={value} className="chip" href={value === rating ? '/cooks' : `/cooks?rating=${value}`} aria-current={value === rating || undefined}>{RATING_LABELS[value]}</Link>)}
      </nav>
      <CookEntries cooks={cooks} showRecipe />
      {cooks.length === 0 && (
        <div className="empty">
          <h2>{rating ? `Nothing rated ${RATING_LABELS[rating].toLowerCase()} yet` : 'Nothing cooked yet'}</h2>
          <Link className="button" href={rating ? '/cooks' : '/recipes'}>{rating ? 'Show every cook' : 'Pick a recipe to log'}</Link>
        </div>
      )}
      <Tabs current="/cooks" />
    </main>
  );
}
