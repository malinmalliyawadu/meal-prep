'use client';
import { CalendarOff, Play, Repeat2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { updateRotationAction } from '@/app/actions';
import type { RotationChange, RotationWeek } from '@/services/rotation';

type Props = { week: string; status: RotationWeek['status']; startNow?: { slotId: string; recipeId: string; portions: number }[]; startPlace?: number };

export function WeekActions({ week, status, startNow, startPlace }: Props) {
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const run = (change: RotationChange) => start(async () => {
    const result = await updateRotationAction(change).catch(() => ({ error: 'Couldn’t reach the server. Try again.' }));
    setError(result?.error ?? '');
  });

  return (
    <>
      {startNow && <button className="button on-dish-solid" disabled={pending} onClick={() => run({ action: 'set_order', slots: startNow, thisWeek: startPlace })}><Play aria-hidden />Start this week</button>}
      {(status === 'planned' || status === 'swapped') && <Link className="button on-dish-soft" href={`/rotation/swap?week=${week}`}><Repeat2 aria-hidden />Swap</Link>}
      {status === 'planned' && <button className="button on-dish-soft" disabled={pending} onClick={() => run({ action: 'skip', week })}><CalendarOff aria-hidden />Skip</button>}
      {(status === 'skipped' || status === 'swapped') && <button className="button on-dish-soft" disabled={pending} onClick={() => run({ action: 'restore', week })}><Undo2 aria-hidden />{status === 'skipped' ? 'Cook this week after all' : 'Undo swap'}</button>}
      {error && <p className="log-error" role="alert">{error}</p>}
    </>
  );
}
