import { beforeEach, expect, it } from 'vitest';
import { getDb } from '../src/db';
import { user } from '../src/db/auth-schema';
import { createAuth } from '../src/lib/create-auth';
import { ensureOwner } from '../src/lib/owner';
import { emptyDatabase } from './helpers';

beforeEach(emptyDatabase);
const owner = { email: 'owner@example.test', password: 'correct horse battery' };
const signIn = (body: object) => createAuth().api.signInEmail({ body: body as typeof owner, asResponse: true });

it('creates one owner who can sign in', async () => {
  expect(await ensureOwner(owner)).toBe('created');
  expect(await ensureOwner({ ...owner, email: 'second@example.test' })).toBe('already exists');
  expect(await getDb().select().from(user)).toHaveLength(1);
  expect((await signIn(owner)).status).toBe(200);
  expect((await signIn({ ...owner, password: 'wrong password here' })).status).toBe(401);
});
it('resets the password and ends old sessions', async () => {
  await ensureOwner(owner);
  const cookie = (await signIn(owner)).headers.get('set-cookie')!.split(';')[0]!;
  const session = () => createAuth().api.getSession({ headers: new Headers({ cookie }) });
  expect(await session()).not.toBeNull();
  expect(await ensureOwner({ ...owner, password: 'a different password', reset: true })).toBe('password reset');
  expect(await session()).toBeNull();
  expect((await signIn(owner)).status).toBe(401);
});
it('does not let anyone register', async () => {
  const response = await createAuth().api.signUpEmail({ body: { ...owner, name: 'Someone' }, asResponse: true });
  expect(response.status).toBeGreaterThanOrEqual(400);
  expect(await getDb().select().from(user)).toHaveLength(0);
});
it('refuses a short password', async () => {
  await expect(ensureOwner({ ...owner, password: 'short' })).rejects.toThrow(/12 characters/);
});
