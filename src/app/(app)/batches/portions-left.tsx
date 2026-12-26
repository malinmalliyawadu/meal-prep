'use client';
import { useState, useTransition } from 'react';
import { correctPortionsAction } from '@/app/actions';
import { MAX_PORTIONS } from '@/domain/constants';
import { problemWith } from '@/lib/run-action';

export function PortionsLeft({ id, name, left }: { id: string; name: string; left: number }) {
  const [value, setValue] = useState(String(left));
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const changed = value !== '' && Number(value) !== left;
  return (
    <form className="order-controls" onSubmit={(event) => { event.preventDefault(); start(async () => setError(await problemWith(correctPortionsAction({ batchId: id, portionsLeft: Number(value) })))); }}>
      <label>Portions left<input type="number" inputMode="numeric" min={0} max={MAX_PORTIONS} required value={value} onChange={(event) => setValue(event.target.value)} aria-label={`Portions of ${name} left`} /></label>
      {changed && <button className="button on-dish-solid" disabled={pending}>{pending ? 'Saving' : 'Save'}</button>}
      {error && <p className="log-error" role="alert">{error}</p>}
    </form>
  );
}
