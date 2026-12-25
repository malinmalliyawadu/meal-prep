import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Tabs } from '@/components/tabs';
import { requireUser } from '@/lib/auth';
import { ServiceError } from '@/services/errors';
import { getShoppingList } from '@/services/shopping';
import { ListView } from './list-view';

export const metadata: Metadata = { title: 'Shopping list' };

export default async function ShoppingListPage({ params }: PageProps<'/shopping/[id]'>) {
  await requireUser();
  const list = await getShoppingList((await params).id).catch((error) => {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  });
  return <main className="page tabbed shop"><ListView key={list.id} list={list} /><Tabs current="/shopping" /></main>;
}
