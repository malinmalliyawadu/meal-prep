import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { ServiceError } from '../services/errors';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 15_000;

type Transport = (url: string, init: RequestInit) => Promise<Response>;
/** HTTPS only. Refuses any host that resolves to a private address, and connects to the exact address it checked. */
const guardedFetch: Transport = async (url, init) => fetchClientMetadataResource(url, init);

const failed = (message: string) => new ServiceError('invalid', message);

/** Reads one public web page. Every redirect goes through the same checks as the first address. */
export async function fetchPage(address: string, transport: Transport = guardedFetch): Promise<{ url: string; html: string }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = checkAddress(address);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await transport(url.href, {
        signal, redirect: 'manual',
        // Says honestly what this is. A site that refuses it is left alone.
        headers: { 'user-agent': 'MealPrep/1.0 (personal recipe import)', accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-NZ,en', 'accept-encoding': 'identity' },
      });
      const next = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && next) {
        await response.body?.cancel();
        url = checkAddress(next, url);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw failed(describeStatus(response.status));
      }
      if (!/html/i.test(response.headers.get('content-type') ?? '')) {
        await response.body?.cancel();
        throw failed('That link is not a web page. Paste the recipe instead.');
      }
      return { url: url.href, html: await readBody(response) };
    }
    throw failed('That link redirects too many times. Paste the recipe instead.');
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    if (signal.aborted) throw failed('That site took too long to answer. Try again, or paste the recipe instead.');
    console.warn('Import could not reach a page:', error instanceof Error ? error.message : error);
    throw failed('Couldn’t reach that site. Check the link, or paste the recipe instead.');
  }
}

function checkAddress(address: string, base?: URL): URL {
  if (!URL.canParse(address, base)) throw failed('That is not a web address.');
  const url = new URL(address, base);
  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.protocol !== 'https:' || url.port || url.username || url.password) throw failed('Use a normal web address, like https://example.com/recipe.');
  url.hash = '';
  return url;
}

function describeStatus(status: number): string {
  if (status === 404 || status === 410) return 'That page does not exist. Check the link.';
  if ([401, 402, 403, 406, 429, 451].includes(status)) return 'That site does not allow automatic import. Paste the recipe instead.';
  return `That site answered with an error (${status}). Try again later, or paste the recipe instead.`;
}

async function readBody(response: Response): Promise<string> {
  const encoding = response.headers.get('content-encoding')?.toLowerCase() ?? 'identity';
  let body = response.body;
  if (!body) return '';
  if (encoding === 'gzip') body = body.pipeThrough(new DecompressionStream('gzip') as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>);
  else if (encoding !== 'identity') throw failed('That site sent a page in a form this app cannot read. Paste the recipe instead.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Counted after unpacking, so a small file cannot expand without limit.
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw failed('That page is too large to import. Paste the recipe instead.');
    chunks.push(chunk);
  }
  const charset = /charset=["']?([\w-]+)/i.exec(response.headers.get('content-type') ?? '')?.[1] ?? 'utf-8';
  const bytes = Buffer.concat(chunks);
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}
