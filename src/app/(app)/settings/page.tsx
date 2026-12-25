import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { mcpAddresses } from '@/lib/claude';
import { listConnections } from '@/lib/connections';
import { asTheme, THEME_COOKIE } from '@/lib/theme';
import { getFoodData } from '@/services/foods';
import { getNutritionProfile } from '@/services/targets';
import { ClaudeConnection, FoodData, Passkeys, SignOut, ThemePicker } from './controls';
import { TargetsForm } from './targets-form';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const user = await requireUser();
  const theme = asTheme((await cookies()).get(THEME_COOKIE)?.value);
  const [connections, foodData, profile] = await Promise.all([listConnections(), getFoodData(), getNutritionProfile()]);
  return (
    <main className="page form">
      <header className="masthead">
        <h1>Settings</h1>
        <Link className="icon-button" href="/recipes" aria-label="Back to recipes"><ArrowLeft aria-hidden /></Link>
      </header>
      <section><h2>Appearance</h2><ThemePicker theme={theme} /></section>
      <section><h2>Passkeys</h2><Passkeys /></section>
      <section><h2>Claude</h2><ClaudeConnection address={mcpAddresses().resource} connections={connections.map(({ clientId, name }) => ({ clientId, name }))} /></section>
      <section><h2>Nutrition targets</h2><TargetsForm profile={profile} /></section>
      <section><h2>Rest of your diet</h2><p className="muted">Food and supplements you have besides your meal prep.</p><Link className="button quiet" href="/diet">Regular foods and supplements</Link></section>
      <section><h2>Food data</h2><FoodData sources={foodData.map(({ source, name, release, foods }) => ({ source, name, release, foods }))} /></section>
      <section><h2>Archive</h2><Link className="button quiet" href="/recipes?archived=1">See archived recipes</Link></section>
      <section><h2>Account</h2><p className="muted">Signed in as {user.email}</p><SignOut /></section>
    </main>
  );
}
