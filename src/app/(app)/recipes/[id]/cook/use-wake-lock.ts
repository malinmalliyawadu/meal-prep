import { useEffect, useState } from 'react';

/** Keeps the screen on. The browser drops the lock when you switch apps, so ask again on return. */
export function useWakeLock() {
  const [state, setState] = useState<'pending' | 'on' | 'off'>('pending');
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const request = async () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (stopped) return void next.release();
        lock = next;
        next.addEventListener('release', () => !stopped && setState('off'));
        setState('on');
      } catch {
        if (!stopped) setState('off'); // unsupported, not on https, or low battery
      }
    };
    void request();
    // Some phones only allow it after a tap.
    document.addEventListener('visibilitychange', request);
    document.addEventListener('pointerup', request);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', request);
      document.removeEventListener('pointerup', request);
      void lock?.release();
    };
  }, []);
  return state;
}
