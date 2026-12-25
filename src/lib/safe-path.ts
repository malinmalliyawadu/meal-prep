/** Only allows a path on this site, so a sign-in link can never send you elsewhere. */
export function safePath(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/')) return '/';
  const base = 'http://internal.invalid';
  try {
    const url = new URL(value, base);
    const path = url.pathname + url.search;
    return url.origin === base && !path.startsWith('//') && !path.startsWith('/sign-in') ? path : '/';
  } catch {
    return '/';
  }
}
