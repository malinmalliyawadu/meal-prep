import { createHash, randomBytes } from 'node:crypto';
import { createAuth } from '../src/lib/create-auth';
import { ensureOwner } from '../src/lib/owner';
import { serveMcp } from '../src/mcp/endpoint';

export const APP = 'http://localhost:3000';
export const RESOURCE = `${APP}/mcp`;
export const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
export const CLAUDE_CODE = 'https://claude.ai/oauth/claude-code-client-metadata';
export const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

/** Exactly what Claude published on 25 December 2026. */
const DOCUMENTS: Record<string, object> = {
  [CLAUDE]: {
    client_id: CLAUDE, client_name: 'Claude', client_uri: 'https://claude.ai', redirect_uris: [CALLBACK],
    grant_types: ['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:jwt-bearer'], response_types: ['code'], token_endpoint_auth_method: 'none',
  },
  [CLAUDE_CODE]: {
    client_id: CLAUDE_CODE, client_name: 'Claude Code', client_uri: 'https://claude.ai', redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/callback'],
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], application_type: 'native', token_endpoint_auth_method: 'none',
  },
};
export const fetched: string[] = [];
export const testAuth = () => createAuth({ fetchClientMetadata: async (url) => {
  fetched.push(String(url));
  const document = DOCUMENTS[String(url)];
  return document ? Response.json(document) : new Response(null, { status: 404 });
} });
export type TestAuth = ReturnType<typeof testAuth>;

const owner = { email: 'owner@example.test', password: 'correct horse battery' };
export async function signIn(auth: TestAuth) {
  await ensureOwner(owner);
  const response = await auth.api.signInEmail({ body: owner, asResponse: true });
  return response.headers.get('set-cookie')!.split(';')[0]!;
}

const verifier = randomBytes(32).toString('base64url');
export const authorizeUrl = (changes: Record<string, string | null> = {}) => {
  const url = new URL(`${APP}/api/auth/oauth2/authorize`);
  const params = {
    response_type: 'code', client_id: CLAUDE, redirect_uri: CALLBACK, scope: 'meals offline_access', state: 'some-state', resource: RESOURCE,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...changes,
  };
  for (const [name, value] of Object.entries(params)) if (value !== null) url.searchParams.set(name, value);
  return url;
};
export const visit = (auth: TestAuth, url: URL, cookie = '') => auth.handler(new Request(url, { headers: { cookie } }));
export const answer = async (auth: TestAuth, consentPage: string, cookie: string, accept = true) => {
  const response = await auth.handler(new Request(`${APP}/api/auth/oauth2/consent`, {
    method: 'POST', headers: { cookie, origin: APP, 'content-type': 'application/json' }, body: JSON.stringify({ accept, oauth_query: new URL(consentPage, APP).search.slice(1) }),
  }));
  return { status: response.status, url: ((await response.json()) as { url?: string }).url };
};
export const token = (auth: TestAuth, body: Record<string, string>) => auth.handler(new Request(`${APP}/api/auth/oauth2/token`, {
  method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body),
}));
export const exchange = (auth: TestAuth, code: string, changes: Record<string, string> = {}) => token(auth, {
  grant_type: 'authorization_code', client_id: CLAUDE, redirect_uri: CALLBACK, code, code_verifier: verifier, resource: RESOURCE, ...changes,
});
export const refresh = (auth: TestAuth, refreshToken: string) => token(auth, { grant_type: 'refresh_token', client_id: CLAUDE, refresh_token: refreshToken, resource: RESOURCE });

export type Tokens = { access_token: string; refresh_token: string; scope: string; expires_in: number };
/** Everything a person does once: sign in, allow Claude, and Claude swaps the code for tokens. */
export async function connect(auth: TestAuth) {
  const cookie = await signIn(auth);
  const consentPage = (await visit(auth, authorizeUrl(), cookie)).headers.get('location')!;
  const { url } = await answer(auth, consentPage, cookie);
  const tokens = (await (await exchange(auth, new URL(url!).searchParams.get('code')!)).json()) as Tokens;
  return { cookie, tokens };
}

export const callMcp = (auth: TestAuth, accessToken?: string, headers: Record<string, string> = {}) => serveMcp(new Request(RESOURCE, {
  method: 'POST',
  headers: { host: 'localhost:3000', accept: 'application/json, text/event-stream', 'content-type': 'application/json', ...(accessToken && { authorization: `Bearer ${accessToken}` }), ...headers },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
}), auth);
