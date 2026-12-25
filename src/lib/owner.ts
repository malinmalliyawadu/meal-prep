import { eq } from 'drizzle-orm';
import { getDb } from '../db';
import { account, session, user } from '../db/auth-schema';
import { disconnect } from './connections';
import { createAuth } from './create-auth';

export type OwnerResult = 'created' | 'password reset' | 'already exists';

/** Creates the only account. With reset, sets a new password, signs out every device and disconnects Claude. */
export async function ensureOwner({ email, password, reset = false }: { email: string; password: string; reset?: boolean }): Promise<OwnerResult> {
  const db = getDb();
  const [existing] = await db.select({ id: user.id }).from(user).limit(1);
  if (existing && !reset) return 'already exists';
  if (password.length < 12) throw new Error('OWNER_PASSWORD must be at least 12 characters.');
  const context = await createAuth().$context;
  const hash = await context.password.hash(password);
  if (existing) {
    await db.transaction(async (tx) => {
      await tx.update(account).set({ password: hash, updatedAt: new Date() }).where(eq(account.userId, existing.id));
      await tx.delete(session).where(eq(session.userId, existing.id));
      await disconnect(undefined, tx);
    });
    return 'password reset';
  }
  const created = await context.internalAdapter.createUser({ email: email.trim().toLowerCase(), name: 'Owner', emailVerified: true }, { method: 'email-password' });
  await context.internalAdapter.linkAccount({ userId: created.id, providerId: 'credential', accountId: created.id, password: hash });
  return 'created';
}
