import { getOAuthProviderApi, type OAuthOptions } from '@better-auth/oauth-provider';
import {
  bearerAuthChallengeResponse, createMcpHandler, hostHeaderValidationResponse, OAuthError, OAuthErrorCode, originValidationResponse, verifyBearerToken,
} from '@modelcontextprotocol/server';
import { MCP_SCOPE, mcpAddresses } from '../lib/claude';
import type { createAuth } from '../lib/create-auth';
import { createServer } from './server';

type Auth = ReturnType<typeof createAuth>;
const handler = createMcpHandler(createServer, { onerror: (error) => console.error('MCP:', error.message) });

export function protectedResourceMetadata() {
  const { resource, issuer } = mcpAddresses();
  return { resource, authorization_servers: [issuer], scopes_supported: [MCP_SCOPE], bearer_methods_supported: ['header'], resource_name: 'Meal prep' };
}

/** Every request needs a token that was issued for this address and has not been disconnected. */
export async function serveMcp(request: Request, auth: Auth): Promise<Response> {
  const { resource, resourceMetadata, hostname } = mcpAddresses();
  const refused = hostHeaderValidationResponse(request, [hostname]) ?? originValidationResponse(request, [hostname, 'claude.ai']);
  if (refused) return refused;
  const challenge = { requiredScopes: [MCP_SCOPE], resourceMetadataUrl: resourceMetadata };
  try {
    const authInfo = await verifyBearerToken(request.headers.get('authorization'), {
      ...challenge, expectedResource: new URL(resource), verifier: { verifyAccessToken: (token) => verifyAccessToken(auth, token) },
    });
    return await handler.fetch(request, { authInfo });
  } catch (error) {
    if (!(error instanceof OAuthError)) console.error(error);
    return bearerAuthChallengeResponse(error, challenge);
  }
}

async function verifyAccessToken(auth: Auth, token: string) {
  const context = await auth.$context;
  const options = context.getPlugin('oauth-provider')!.options as unknown as OAuthOptions<string[]>;
  const invalid = () => new OAuthError(OAuthErrorCode.InvalidToken, 'This connection has ended. Connect again.');
  const claims = await Promise.resolve(getOAuthProviderApi({ context } as unknown as Parameters<typeof getOAuthProviderApi>[0], options).validateAccessToken(token))
    .catch((error: { body?: { error?: string } }) => { throw error.body?.error ? invalid() : error; });
  if (!claims.active || !claims.sub || !claims.exp) throw invalid();
  const { resource } = mcpAddresses();
  return {
    token, clientId: String(claims.client_id), scopes: String(claims.scope ?? '').split(' '), expiresAt: claims.exp,
    resource: [claims.aud].flat().includes(resource) ? new URL(resource) : undefined,
  };
}
