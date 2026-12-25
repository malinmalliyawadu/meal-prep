'use client';
import { useState } from 'react';

export function ConnectForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function answer(accept: boolean) {
    setBusy(true);
    setError('');
    const result = await fetch('/api/auth/oauth2/consent', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accept, oauth_query: window.location.search.slice(1) }),
    }).then((response) => (response.ok ? response.json() : null)).catch(() => null);
    if (result?.url) return window.location.assign(result.url);
    setBusy(false);
    setError('That didn’t work. Go back to Claude and connect again.');
  }
  return (
    <div className="stack">
      <p className="error" role="alert">{error}</p>
      <button className="button" disabled={busy} onClick={() => answer(true)}>Connect</button>
      <button className="button quiet" disabled={busy} onClick={() => answer(false)}>Don’t connect</button>
    </div>
  );
}
