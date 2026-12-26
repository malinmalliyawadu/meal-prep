'use client';
import { SkipForward } from 'lucide-react';
import { useState, useTransition } from 'react';
import { updateRotationAction } from '@/app/actions';
import { problemWith } from '@/lib/run-action';

export function SkipButton({ slotId, name }: { slotId: string; name: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  return (
    <>
      <button className="button on-dish-soft" disabled={pending} onClick={() => start(async () => setError(await problemWith(updateRotationAction({ action: 'skip', slotId }))))}><SkipForward aria-hidden />Skip<span className="visually-hidden"> {name}, and move it to the back</span></button>
      {error && <p className="log-error" role="alert">{error}</p>}
    </>
  );
}
