import { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider';
import { getAuth } from '@/lib/auth';

/** Tells Claude where to sign in (RFC 8414). */
export const GET = (request: Request) => oauthProviderAuthServerMetadata(getAuth())(request);
