'use client';
import { KeyRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { authClient } from '@/lib/auth-client';

export function SignInForm({ next }: { next: string }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // A full page load, so nothing from the signed-out visit stays cached.
  const done = () => window.location.assign(next);

  async function withPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    const { error } = await authClient.signIn.email({ email: String(form.get('email')), password: String(form.get('password')) })
      .catch(() => ({ error: { status: 0 } }));
    if (!error) return done();
    setBusy(false);
    setError(error.status === 429 ? 'Too many tries. Wait a minute, then try again.'
      : error.status === 401 || error.status === 400 ? 'That email and password don’t match.' : 'Couldn’t reach the server. Check your connection and try again.');
  }

  async function withPasskey() {
    setBusy(true);
    setError('');
    const result = await authClient.signIn.passkey().catch(() => null);
    if (result && !result.error) return done();
    setBusy(false);
    setError('Passkey sign-in didn’t finish. Try again, or use your password.');
  }

  return (
    <form onSubmit={withPassword} className="stack">
      <label className="field">Email<input name="email" type="email" autoComplete="username" autoCapitalize="none" required /></label>
      <label className="field">Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <p className="error" role="alert">{error}</p>
      <button className="button" disabled={busy}>{busy ? 'Signing in' : 'Sign in'}</button>
      <button className="button quiet" type="button" onClick={withPasskey} disabled={busy}><KeyRound aria-hidden />Use a passkey</button>
    </form>
  );
}
