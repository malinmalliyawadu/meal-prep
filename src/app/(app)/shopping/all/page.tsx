import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Tabs } from '@/components/tabs';
import { formatDate, todayInNz } from '@/domain/dates';
import { requireUser } from '@/lib/auth';
import { listShoppingLists } from '@/services/shopping';

export const metadata: Metadata = { title: 'All shopping lists' };

export default async function AllListsPage() {
  await requireUser();
  const [current, finished] = await Promise.all([listShoppingLists(), listShoppingLists({ archived: true })]);
  return (
    <main className="page tabbed">
      <header className="masthead"><h1>All lists</h1><Link className="icon-button" href="/shopping" aria-label="Back to shopping"><ArrowLeft aria-hidden /></Link></header>
      {[{ title: 'In use', lists: current }, { title: 'Finished', lists: finished }].map(({ title, lists }) => (
        <section key={title} className="list-index">
          <h2>{title}</h2>
          {lists.length === 0 && <p className="muted">None.</p>}
          <ul>{lists.map((list) => <li key={list.id}><Link href={`/shopping/${list.id}`}><strong>{list.name}</strong>{formatDate(todayInNz(list.createdAt))}, {list.ticked} of {list.total} ticked</Link></li>)}</ul>
        </section>
      ))}
      <Tabs current="/shopping" />
    </main>
  );
}
