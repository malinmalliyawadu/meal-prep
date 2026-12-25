import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../src/db';
import { oauthAccessToken, oauthRefreshToken, session } from '../src/db/auth-schema';
import { resumeOAuth } from '../src/lib/claude';
import { disconnect, listConnections } from '../src/lib/connections';
import { ensureOwner } from '../src/lib/owner';
import { protectedResourceMetadata } from '../src/mcp/endpoint';
import { answer, APP, authorizeUrl, CALLBACK, callMcp, CLAUDE, CLAUDE_CODE, connect, exchange, fetched, refresh, RESOURCE, signIn, testAuth, visit, type Tokens } from './claude';
import { emptyDatabase } from './helpers';

beforeEach(emptyDatabase);
const locationOf = (response: Response) => response.headers.get('location') ?? '';

describe('finding out how to connect', () => {
  it('points a caller with no token to the sign-in details', async () => {
    const response = await callMcp(testAuth());
    expect(response.status).toBe(401);
    const challenge = response.headers.get('www-authenticate')!;
    expect(challenge).toContain(`resource_metadata="${APP}/.well-known/oauth-protected-resource/mcp"`);
    expect(challenge).toContain('scope="meals"');
    expect(protectedResourceMetadata()).toMatchObject({ resource: RESOURCE, authorization_servers: [`${APP}/api/auth`], scopes_supported: ['meals'] });
  });
  it('advertises what Claude needs and no open registration', async () => {
    const metadata = await testAuth().api.getOAuthServerConfig();
    expect(metadata).toMatchObject({ issuer: `${APP}/api/auth`, client_id_metadata_document_supported: true, code_challenge_methods_supported: ['S256'], scopes_supported: ['meals', 'offline_access'] });
    expect(metadata.token_endpoint_auth_methods_supported).toContain('none');
    expect(metadata.registration_endpoint).toBeUndefined();
  });
});

describe('connecting', () => {
  it('asks you to sign in, then to allow it, then works', async () => {
    const auth = testAuth();
    const signInPage = locationOf(await visit(auth, authorizeUrl()));
    expect(signInPage).toMatch(/^(http:\/\/localhost:3000)?\/sign-in\?/);
    const resume = resumeOAuth(Object.fromEntries(new URL(signInPage, APP).searchParams))!;
    const cookie = await signIn(auth);
    const consentPage = locationOf(await visit(auth, new URL(resume, APP), cookie));
    expect(consentPage).toMatch(/\/connect\?/);
    const { url } = await answer(auth, consentPage, cookie);
    const back = new URL(url!);
    expect(back.origin + back.pathname).toBe(CALLBACK);
    expect(back.searchParams.get('state')).toBe('some-state');
    expect(back.searchParams.get('iss')).toBe(`${APP}/api/auth`);
    const tokens = (await (await exchange(auth, back.searchParams.get('code')!)).json()) as Tokens;
    expect((await callMcp(auth, tokens.access_token)).status).toBe(200);
    expect((await listConnections()).map((connection) => connection.name)).toEqual(['Claude']);
  });
  it('gives nothing away when you say no', async () => {
    const auth = testAuth();
    const cookie = await signIn(auth);
    const { url } = await answer(auth, locationOf(await visit(auth, authorizeUrl(), cookie)), cookie, false);
    expect(new URL(url!).searchParams.get('error')).toBe('access_denied');
    expect(new URL(url!).searchParams.has('code')).toBe(false);
  });
  it('lets Claude Code use any local port', async () => {
    const auth = testAuth();
    const cookie = await signIn(auth);
    for (const redirect of ['http://localhost:53682/callback', 'http://127.0.0.1:41000/callback']) {
      expect(locationOf(await visit(auth, authorizeUrl({ client_id: CLAUDE_CODE, redirect_uri: redirect }), cookie))).toMatch(/\/connect\?/);
    }
  });
  it('refuses any other app without even looking it up', async () => {
    const auth = testAuth();
    const cookie = await signIn(auth);
    fetched.length = 0;
    for (const client_id of ['https://evil.example/client', 'http://169.254.169.254/latest', `${CLAUDE}?x=1`, 'made-up']) {
      const response = await visit(auth, authorizeUrl({ client_id }), cookie);
      expect(locationOf(response)).not.toMatch(/\/connect\?|code=/);
    }
    expect(fetched).toEqual([]);
  });
  it('never sends a code to an address Claude did not publish', async () => {
    const auth = testAuth();
    const cookie = await signIn(auth);
    for (const redirect_uri of ['https://evil.example/callback', `${CALLBACK}/extra`, 'http://localhost:5000/callback']) {
      const location = locationOf(await visit(auth, authorizeUrl({ redirect_uri }), cookie));
      expect(location.startsWith(redirect_uri)).toBe(false);
      expect(location).not.toMatch(/\/connect\?|code=/);
    }
  });
  it('requires PKCE', async () => {
    const auth = testAuth();
    const cookie = await signIn(auth);
    expect(locationOf(await visit(auth, authorizeUrl({ code_challenge: null, code_challenge_method: null }), cookie))).not.toMatch(/\/connect\?|code=/);
    const { url } = await answer(auth, locationOf(await visit(auth, authorizeUrl(), cookie)), cookie);
    const code = new URL(url!).searchParams.get('code')!;
    expect((await exchange(auth, code, { code_verifier: 'x'.repeat(43) })).status).toBeGreaterThanOrEqual(400);
  });
  it('refuses a changed or unsigned request to allow access', async () => {
    const auth = testAuth();
    const cookie = await signIn(auth);
    const page = locationOf(await visit(auth, authorizeUrl(), cookie));
    expect((await answer(auth, page.replace('some-state', 'other-state'), cookie)).status).toBe(400);
    expect((await answer(auth, page, '')).status).toBe(401);
  });
  it('does not let anyone register or edit an app', async () => {
    const auth = testAuth();
    const cookie = await signIn(auth);
    for (const path of ['register', 'create-client', 'update-client', 'delete-client']) {
      const response = await auth.handler(new Request(`${APP}/api/auth/oauth2/${path}`, {
        method: 'POST', headers: { cookie, origin: APP, 'content-type': 'application/json' }, body: JSON.stringify({ client_id: CLAUDE, update: {}, client_name: 'x', redirect_uris: ['https://evil.example/cb'] }),
      }));
      expect(response.status, path).toBeGreaterThanOrEqual(400);
    }
  });
});

describe('staying connected', () => {
  it('swaps a refresh token for new tokens, and forgives a quick retry', async () => {
    const auth = testAuth();
    const { tokens } = await connect(auth);
    const next = (await (await refresh(auth, tokens.refresh_token)).json()) as Tokens;
    expect(next.refresh_token).not.toBe(tokens.refresh_token);
    expect((await callMcp(auth, next.access_token)).status).toBe(200);
    expect(await (await refresh(auth, tokens.refresh_token)).json()).toMatchObject({ refresh_token: next.refresh_token });
  });
  it('survives you signing out of the site, or that sign-in expiring', async () => {
    for (const end of [
      (cookie: string, auth: ReturnType<typeof testAuth>) => auth.api.signOut({ headers: new Headers({ cookie }) }),
      () => getDb().update(session).set({ expiresAt: new Date(Date.now() - 1000) }),
    ]) {
      await emptyDatabase();
      const auth = testAuth();
      const { cookie, tokens } = await connect(auth);
      await end(cookie, auth);
      const response = await refresh(auth, tokens.refresh_token);
      expect(response.status).toBe(200);
      expect((await callMcp(auth, ((await response.json()) as Tokens).access_token)).status).toBe(200);
    }
  });
  it('stops at once when you disconnect or reset your password', async () => {
    for (const end of [() => disconnect(CLAUDE), () => ensureOwner({ email: 'owner@example.test', password: 'another long password', reset: true })]) {
      await emptyDatabase();
      const auth = testAuth();
      const { tokens } = await connect(auth);
      expect((await callMcp(auth, tokens.access_token)).status).toBe(200);
      await end();
      expect((await callMcp(auth, tokens.access_token)).status).toBe(401);
      const response = await refresh(auth, tokens.refresh_token);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: 'invalid_grant' });
      expect(await listConnections()).toEqual([]);
    }
  });
  it('stores no usable token', async () => {
    const auth = testAuth();
    const { tokens } = await connect(auth);
    const saved = JSON.stringify([await getDb().select().from(oauthAccessToken), await getDb().select().from(oauthRefreshToken)]);
    expect(saved).not.toContain(tokens.access_token);
    expect(saved).not.toContain(tokens.refresh_token);
  });
});

describe('guarding /mcp', () => {
  it('refuses made-up, expired and wrong-address tokens', async () => {
    const auth = testAuth();
    const { tokens, cookie } = await connect(auth);
    expect((await callMcp(auth, 'made-up')).status).toBe(401);
    expect((await callMcp(auth, undefined, { cookie })).status).toBe(401);
    await getDb().update(oauthAccessToken).set({ resources: null });
    expect((await callMcp(auth, tokens.access_token)).status).toBe(401);
    await getDb().update(oauthAccessToken).set({ resources: [RESOURCE] });
    expect((await callMcp(auth, tokens.access_token)).status).toBe(200);
    await getDb().update(oauthAccessToken).set({ scopes: ['offline_access'] });
    expect((await callMcp(auth, tokens.access_token)).status).toBe(403);
    await getDb().update(oauthAccessToken).set({ scopes: ['meals'], expiresAt: sql`now() - interval '1 second'` }).where(eq(oauthAccessToken.clientId, CLAUDE));
    expect((await callMcp(auth, tokens.access_token)).status).toBe(401);
  });
  it('refuses other websites and other host names', async () => {
    const auth = testAuth();
    const { tokens } = await connect(auth);
    expect((await callMcp(auth, tokens.access_token, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await callMcp(auth, tokens.access_token, { host: 'evil.example' })).status).toBe(403);
    expect((await callMcp(auth, tokens.access_token, { origin: 'https://claude.ai' })).status).toBe(200);
  });
});
