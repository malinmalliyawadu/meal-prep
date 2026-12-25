/** The only apps that can connect. These are the client identities Claude publishes. */
export const CLAUDE_CLIENTS: Record<string, { name: string; detail: string }> = {
  'https://claude.ai/oauth/mcp-oauth-client-metadata': { name: 'Claude', detail: 'on the web, desktop and phone' },
  'https://claude.ai/oauth/claude-code-client-metadata': { name: 'Claude Code', detail: 'on this computer' },
};
/** The one permission: read and change everything in the app except your account. */
export const MCP_SCOPE = 'meals';

/** Must match the address typed into Claude exactly, so it is built from APP_URL and nothing else. */
export function mcpAddresses(appUrl = process.env.APP_URL ?? '') {
  const { origin, hostname } = new URL(appUrl);
  return { resource: `${origin}/mcp`, issuer: `${origin}/api/auth`, resourceMetadata: `${origin}/.well-known/oauth-protected-resource/mcp`, hostname };
}

const OAUTH_PARAMS = ['response_type', 'client_id', 'redirect_uri', 'scope', 'state', 'code_challenge', 'code_challenge_method', 'resource'];

/** When Claude sent you to sign in, this is the request to go back to afterwards. */
export function resumeOAuth(params: Record<string, string | string[] | undefined>): string | null {
  if (!params.client_id || !params.sig) return null;
  const query = new URLSearchParams();
  for (const name of OAUTH_PARAMS) for (const value of [params[name] ?? []].flat()) query.append(name, value);
  // Any other prompt would ask for a sign-in that has just happened, and go round in circles.
  if (params.prompt === 'consent') query.set('prompt', 'consent');
  return `/api/auth/oauth2/authorize?${query}`;
}
