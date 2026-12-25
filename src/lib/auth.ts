import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { createAuth } from './create-auth';

const store = globalThis as unknown as { mealPrepAuth?: ReturnType<typeof createAuth> };
export const getAuth = () => (store.mealPrepAuth ??= createAuth());

const currentUser = cache(async () => (await getAuth().api.getSession({ headers: await headers() }))?.user ?? null);

/** Call first in every page and server action. The proxy only checks that a cookie exists. */
export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect('/sign-in');
  return user;
}
export const isSignedIn = async () => (await currentUser()) !== null;
