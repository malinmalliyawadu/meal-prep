import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { updateShoppingListAction } from '@/app/actions';
import type { ShoppingItem } from '@/services/shopping';

type Tick = { value: boolean; sent: boolean };
type Ticks = Record<string, Tick>;

/**
 * Ticks show at once and are kept on the phone until the server has them,
 * so losing signal in the supermarket, or reopening the page later, loses nothing.
 */
export function useTicks(listId: string, items: ShoppingItem[]) {
  const key = `unsent-ticks:${listId}`;
  const [ticks, setTicks] = useState<Ticks>({});
  const latest = useRef<Ticks>({});
  const sending = useRef(false);
  const [error, setError] = useState('');
  const router = useRouter();

  const write = useCallback((next: Ticks) => {
    latest.current = next;
    setTicks(next);
    const unsent = Object.fromEntries(Object.entries(next).filter(([, tick]) => !tick.sent).map(([id, tick]) => [id, tick.value]));
    try {
      if (Object.keys(unsent).length) localStorage.setItem(key, JSON.stringify(unsent));
      else localStorage.removeItem(key);
    } catch { /* storage full or blocked: ticks still work while the page is open */ }
  }, [key]);

  const send = useCallback(async () => {
    if (sending.current) return;
    const unsent = Object.entries(latest.current).filter(([, tick]) => !tick.sent);
    if (!unsent.length) return;
    sending.current = true;
    let again = false;
    try {
      const ids = (value: boolean) => { const some = unsent.filter(([, tick]) => tick.value === value).map(([id]) => id); return some.length ? some : undefined; };
      const result = await updateShoppingListAction(listId, { tick: ids(true), untick: ids(false) });
      setError(result?.error ?? '');
      const next = { ...latest.current };
      for (const [id, tick] of unsent) {
        // Leave it unsent if it was tapped again while this was on its way.
        if (next[id]?.value !== tick.value) again = true;
        else if (result?.error) delete next[id];
        else next[id] = { ...tick, sent: true };
      }
      write(next);
      if (result?.error) router.refresh();
      again ||= Object.values(next).some((tick) => !tick.sent);
    } catch (problem) {
      if ((problem as { digest?: string })?.digest?.startsWith('NEXT_')) window.location.reload(); // signed out
      // Otherwise there is no signal. Kept on the phone and tried again below.
    } finally {
      sending.current = false;
    }
    if (again) void send();
  }, [listId, router, write]);

  // Pick up ticks left from last time, dropping any for items no longer listed.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, boolean>;
      const known = new Set(items.map((item) => item.id));
      const entries = Object.entries(saved).filter(([id, value]) => known.has(id) && typeof value === 'boolean');
      if (entries.length) write({ ...Object.fromEntries(entries.map(([id, value]) => [id, { value, sent: false }])), ...latest.current });
    } catch { localStorage.removeItem(key); }
    void send();
    // Only when the list opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Fresh items from the server already include everything it was sent.
  useEffect(() => {
    if (Object.values(latest.current).some((tick) => tick.sent)) write(Object.fromEntries(Object.entries(latest.current).filter(([, tick]) => !tick.sent)));
  }, [items, write]);

  useEffect(() => {
    const retry = () => void send();
    const onVisible = () => { if (document.visibilityState === 'visible') { retry(); router.refresh(); } };
    const timer = setInterval(retry, 10_000);
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); window.removeEventListener('online', retry); document.removeEventListener('visibilitychange', onVisible); };
  }, [router, send]);

  return {
    items: items.map((item) => ({ ...item, ticked: ticks[item.id]?.value ?? item.ticked })),
    waiting: Object.values(ticks).filter((tick) => !tick.sent).length,
    error,
    toggle: (id: string, value: boolean) => { write({ ...latest.current, [id]: { value, sent: false } }); void send(); },
  };
}
