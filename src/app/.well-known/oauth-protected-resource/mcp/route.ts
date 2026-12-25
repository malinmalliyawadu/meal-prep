import { protectedResourceMetadata } from '@/mcp/endpoint';

export const dynamic = 'force-dynamic';
/** Tells Claude which sign-in service protects /mcp (RFC 9728). */
export const GET = () => Response.json(protectedResourceMetadata());
