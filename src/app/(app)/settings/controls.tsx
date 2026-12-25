'use client';
import { Copy, Fingerprint, Unplug } from 'lucide-react';
import { useState, useTransition } from 'react';
import { disconnectAction, setThemeAction } from '@/app/actions';
import { authClient } from '@/lib/auth-client';
import { THEMES, type Theme } from '@/lib/theme';

const LABELS: Record<Theme, string> = { auto: 'Auto', light: 'Light', dark: 'Dark' };

export function ThemePicker({ theme }: { theme: Theme }) {
  const [pending, start] = useTransition();
  return (
    <fieldset className="segments" disabled={pending}>
      <legend className="visually-hidden">Appearance</legend>
      {THEMES.map((option) => <label key={option}><input type="radio" name="theme" checked={theme === option} onChange={() => start(() => setThemeAction(option))} />{LABELS[option]}</label>)}
    </fieldset>
  );
}

export function Passkeys() {
  const { data, isPending } = authClient.useListPasskeys();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    const result = await authClient.passkey.addPasskey({ name: `Added ${new Date().toLocaleDateString('en-NZ')}` }).catch(() => null);
    setBusy(false);
    setMessage(result && !result.error ? 'Passkey added.' : 'No passkey was added. Try again, or keep using your password.');
  }
  return (
    <div className="stack">
      <p className="muted">{isPending ? 'Checking passkeys' : data?.length ? `${data.length} saved. ${data.map((key) => key.name).filter(Boolean).join(', ')}` : 'Sign in with your face, fingerprint or phone PIN instead of your password.'}</p>
      <button className="button quiet" onClick={add} disabled={busy}><Fingerprint aria-hidden />Add a passkey</button>
      <p role="status" className="muted">{message}</p>
    </div>
  );
}

export function ClaudeConnection({ address, connections }: { address: string; connections: { clientId: string; name: string }[] }) {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState('');
  const copy = () => navigator.clipboard.writeText(address).then(() => setMessage('Address copied.'), () => setMessage('This browser blocked copying. Select the address instead.'));
  return (
    <div className="stack">
      <p className="muted">{connections.length ? 'Claude can see and change your recipes, cook log, rotation and shopping lists.' : 'Ask Claude what’s next, log a cook or build a shopping list. In Claude, add a custom connector with this address.'}</p>
      <code className="address">{address}</code>
      <button className="button quiet" onClick={copy}><Copy aria-hidden />Copy address</button>
      {connections.map(({ clientId, name }) => (
        <button key={clientId} className="button quiet" disabled={pending} onClick={() => start(async () => {
          const result = await disconnectAction(clientId).catch(() => ({ error: 'Couldn’t reach the server. Try again.' }));
          setMessage(result?.error ?? `${name} is disconnected.`);
        })}><Unplug aria-hidden />Disconnect {name}</button>
      ))}
      <p role="status" className="muted">{message}</p>
    </div>
  );
}

export function SignOut() {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <button className="button quiet" onClick={async () => {
        const result = await authClient.signOut().catch(() => null);
        if (result && !result.error) window.location.assign('/sign-in');
        else setFailed(true);
      }}>Sign out</button>
      <p className="error" role="alert">{failed && 'You’re still signed in. Check your connection and try again.'}</p>
    </>
  );
}
