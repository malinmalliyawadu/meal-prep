import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { getSupplement } from '@/services/diet';
import { ServiceError } from '@/services/errors';
import { CountButton } from '../../count-button';
import { SupplementForm } from '../supplement-form';

export const metadata: Metadata = { title: 'Supplement' };

export default async function SupplementPage({ params }: PageProps<'/diet/supplements/[id]'>) {
  await requireUser();
  const saved = await getSupplement((await params).id).catch((error: unknown) => { if (error instanceof ServiceError) notFound(); throw error; });
  return (
    <main className="page form">
      <header className="masthead"><h1 className="food-name">{saved.name}</h1><Link className="icon-button" href="/diet" aria-label="Back to the rest of your diet"><ArrowLeft aria-hidden /></Link></header>
      <SupplementForm saved={saved} />
      <CountButton what="supplement" id={saved.id} name={saved.name} stopped={saved.archivedAt !== null} />
    </main>
  );
}
