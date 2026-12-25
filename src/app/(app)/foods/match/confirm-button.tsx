'use client';
import { Check } from 'lucide-react';
import { useState, useTransition } from 'react';
import { saveMatchAction } from '@/app/actions';

export function ConfirmButton({ name, input }: { name: string; input: Parameters<typeof saveMatchAction>[0] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const confirm = () => start(async () => setError((await saveMatchAction(input).catch(() => ({ error: 'Couldn’t reach the server. Try again.' })))?.error ?? ''));
  return (
    <>
      <button className="icon-button" disabled={pending} onClick={confirm} aria-label={`Confirm the food for ${name}`}><Check aria-hidden /></button>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
