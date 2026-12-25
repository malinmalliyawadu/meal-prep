import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { SupplementForm } from '../supplement-form';

export const metadata: Metadata = { title: 'Add a supplement' };

export default async function NewSupplementPage() {
  await requireUser();
  return (
    <main className="page form">
      <header className="masthead"><h1>Add a supplement</h1><Link className="icon-button" href="/diet" aria-label="Back to the rest of your diet"><ArrowLeft aria-hidden /></Link></header>
      <SupplementForm saved={null} />
    </main>
  );
}
