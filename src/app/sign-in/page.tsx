import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Containers } from '@/components/containers';
import { dishStyle } from '@/lib/dish-style';
import { isSignedIn } from '@/lib/auth';
import { resumeOAuth } from '@/lib/claude';
import { safePath } from '@/lib/safe-path';
import { SignInForm } from './sign-in-form';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage({ searchParams }: PageProps<'/sign-in'>) {
  const params = await searchParams;
  const next = resumeOAuth(params) ?? safePath(params.next);
  if (await isSignedIn()) redirect(next);
  return (
    <main className="sign-in" style={dishStyle('turmeric')}>
      <div className="sign-in-art"><Containers count={4} /></div>
      <div className="sign-in-panel">
        <h1>Meal prep</h1>
        <SignInForm next={next} />
      </div>
    </main>
  );
}
