'use client';
import { Archive, ArchiveRestore } from 'lucide-react';
import { useState, useTransition } from 'react';
import { archiveRecipeAction } from '@/app/actions';

export function ArchiveButton({ id, archived }: { id: string; archived: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  return (
    <div>
      <button className="text-link" disabled={pending} onClick={() => start(async () => setError((await archiveRecipeAction(id, !archived))?.error ?? ''))}>
        {archived ? <><ArchiveRestore aria-hidden />Restore recipe</> : <><Archive aria-hidden />Archive recipe</>}
      </button>
      <p className="error" role="alert">{error}</p>
    </div>
  );
}
