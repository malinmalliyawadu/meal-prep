'use client';
import { Check, Pencil } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { approveRecipeAction } from '@/app/actions';

export function ApproveButton({ id, edit }: { id: string; edit: Route }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const approve = () => start(async () => setError((await approveRecipeAction(id).catch(() => ({ error: 'Couldn’t reach the server. Try again.' })))?.error ?? ''));
  return (
    <div className="approve">
      <button className="button dish" disabled={pending} onClick={approve}><Check aria-hidden />Mark ready</button>
      <Link className="button quiet" href={edit}><Pencil aria-hidden />Check and edit</Link>
      <p className="error" role="alert">{error}</p>
    </div>
  );
}
