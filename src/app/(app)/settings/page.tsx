import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { mcpAddresses } from '@/lib/claude';
import { listConnections } from '@/lib/connections';
import { asTheme, THEME_COOKIE } from '@/lib/theme';
import { ClaudeConnection, Passkeys, SignOut, ThemePicker } from './controls';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const user = await requireUser();
  const theme = asTheme((await cookies()).get(THEME_COOKIE)?.value);
  const connections = await listConnections();
  return (
    <main className="page form">
      <header className="masthead">
        <h1>Settings</h1>
        <Link className="icon-button" href="/recipes" aria-label="Back to recipes"><ArrowLeft aria-hidden /></Link>
      </header>
      <section><h2>Appearance</h2><ThemePicker theme={theme} /></section>
      <section><h2>Passkeys</h2><Passkeys /></section>
      <section><h2>Claude</h2><ClaudeConnection address={mcpAddresses().resource} connections={connections.map(({ clientId, name }) => ({ clientId, name }))} /></section>
      <section><h2>Archive</h2><Link className="button quiet" href="/recipes?archived=1">See archived recipes</Link></section>
      <section><h2>Account</h2><p className="muted">Signed in as {user.email}</p><SignOut /></section>
    </main>
  );
}
