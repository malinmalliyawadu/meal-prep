import { getSessionCookie } from 'better-auth/cookies';
import { NextResponse, type NextRequest } from 'next/server';

/** Sends signed-out visitors to sign in. Each page then checks the session itself. */
export function proxy(request: NextRequest) {
  if (getSessionCookie(request)) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  const url = new URL('/sign-in', request.url);
  if (pathname !== '/') url.searchParams.set('next', pathname + search);
  return NextResponse.redirect(url);
}

export const config = { matcher: ['/((?!sign-in|mcp$|\\.well-known/|api/auth/|api/health$|_next/static/|_next/image|icon|apple-icon|manifest.webmanifest).*)'] };
