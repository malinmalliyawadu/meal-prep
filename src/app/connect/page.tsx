import { verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Containers } from '@/components/containers';
import { getAuth, requireUser } from '@/lib/auth';
import { CLAUDE_CLIENTS } from '@/lib/claude';
import { dishStyle } from '@/lib/dish-style';
import { ConnectForm } from './connect-form';

export const metadata: Metadata = { title: 'Connect Claude' };

export default async function ConnectPage({ searchParams }: PageProps<'/connect'>) {
  await requireUser();
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) for (const item of [value ?? []].flat()) query.append(name, item);
  const client = CLAUDE_CLIENTS[query.get('client_id') ?? ''];
  const genuine = client && (await verifyOAuthQueryParams(query.toString(), (await getAuth().$context).secret).catch(() => false));
  return (
    <main className="sign-in" style={dishStyle('capsicum')}>
      <div className="sign-in-art"><Containers count={4} /></div>
      <div className="sign-in-panel">
        {genuine ? (
          <>
            <h1>Connect {client.name}?</h1>
            <p>This lets {client.name} {client.detail} see and change your recipes, cook log, rotation and shopping lists.</p>
            <p className="muted">It can’t delete anything or change your account. Disconnect any time in Settings.</p>
            <ConnectForm />
          </>
        ) : (
          <>
            <h1>This request has expired</h1>
            <p>Go back to Claude and connect again.</p>
            <Link className="button quiet" href="/">Go to this week</Link>
          </>
        )}
      </div>
    </main>
  );
}
