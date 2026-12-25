import { and, eq, gt, isNull, max } from 'drizzle-orm';
import { getDb, type Executor } from '../db';
import { oauthAccessToken, oauthConsent, oauthRefreshToken } from '../db/auth-schema';
import { CLAUDE_CLIENTS } from './claude';

/** The Claude apps that can use the app now. */
export async function listConnections(db: Executor = getDb()) {
  const rows = await db.select({ clientId: oauthRefreshToken.clientId, lastRefreshed: max(oauthRefreshToken.createdAt) }).from(oauthRefreshToken)
    .where(and(isNull(oauthRefreshToken.revoked), gt(oauthRefreshToken.expiresAt, new Date()))).groupBy(oauthRefreshToken.clientId);
  return rows.map((row) => ({ ...row, name: CLAUDE_CLIENTS[row.clientId]?.name ?? row.clientId }));
}

/** Ends access at once. With no client given, ends every connection. */
export async function disconnect(clientId?: string, db: Executor = getDb()) {
  await db.transaction(async (tx) => {
    for (const table of [oauthAccessToken, oauthRefreshToken, oauthConsent]) await tx.delete(table).where(clientId ? eq(table.clientId, clientId) : undefined);
  });
}
