import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { oauthProvider, type ClientMetadataResourceFetch } from '@better-auth/oauth-provider';
import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { getDb } from '../db';
import * as authSchema from '../db/auth-schema';
import { CLAUDE_CLIENTS, MCP_SCOPE, mcpAddresses } from './claude';

/** Tests pass their own fetch, so they never call claude.ai. */
export function createAuth({ fetchClientMetadata = fetchClientMetadataResource }: { fetchClientMetadata?: ClientMetadataResourceFetch } = {}) {
  const baseURL = required('APP_URL');
  return betterAuth({
    baseURL,
    secret: required('BETTER_AUTH_SECRET'),
    database: drizzleAdapter(getDb(), { provider: 'pg', schema: authSchema }),
    // One owner, created by scripts/create-user.ts. Nobody can register.
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    rateLimit: { enabled: true, storage: 'database', customRules: { '/sign-in/email': { window: 60, max: 5 } } },
    telemetry: { enabled: false },
    plugins: [
      passkey({ rpID: new URL(baseURL).hostname, rpName: 'Meal prep', origin: new URL(baseURL).origin }),
      oauthProvider({
        loginPage: '/sign-in',
        consentPage: '/connect',
        scopes: [MCP_SCOPE, 'offline_access'],
        grantTypes: ['authorization_code', 'refresh_token'],
        resources: [mcpAddresses(baseURL).resource],
        // There is one resource, so linking it to each client would add nothing.
        enforcePerClientResources: false,
        // Tokens are looked up on every request, so disconnecting works at once.
        disableJwtPlugin: true,
        refreshTokenExpiresIn: 60 * 60 * 24 * 90,
        // Lets Claude retry a refresh whose reply was lost, instead of being signed out.
        refreshTokenReuseInterval: 30,
        // Nobody registers or edits clients, not even the owner. Claude is the only one.
        clientPrivileges: () => false,
        resourcePrivileges: () => false,
      }),
      cimd({
        fetchClientMetadataResource: fetchClientMetadata,
        metadataProfile: 'mcp-2026-07-28',
        isMetadataDocumentUrlAllowed: (url) => Object.hasOwn(CLAUDE_CLIENTS, url),
        metadataRevalidationInterval: '1d',
        metadataStaleIfError: '24h',
      }),
      nextCookies(),
    ],
  });
}

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}
