'use client';
import { useState, useTransition } from 'react';
import { stopCountingAction } from '@/app/actions';
import { problemFrom } from './save';

export function CountButton({ what, id, name, stopped = false }: { what: 'food' | 'supplement'; id: string; name: string; stopped?: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  return (
    <div>
      <button type="button" className="text-link" disabled={pending} onClick={() => start(async () => setError(await problemFrom(stopCountingAction(what, id, !stopped))))}>
        {stopped ? 'Count again' : 'Stop counting this'}<span className="visually-hidden">: {name}</span>
      </button>
      <p className="error" role="alert">{error}</p>
    </div>
  );
}
