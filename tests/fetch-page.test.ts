import { gzipSync } from 'node:zlib';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPage } from '../src/lib/fetch-page';

const html = (body: BodyInit = '<p>hi</p>', headers: Record<string, string> = {}, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });

describe('refusing private addresses', () => {
  it.each(['127.0.0.1', '10.0.0.5', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '2130706433', '0x7f.1', '[::1]', '[::ffff:127.0.0.1]', '[fd00::1]', '[fe80::1]', '[64:ff9b::7f00:1]', 'localhost', 'localhost.'])('%s', async (host) => {
    await expect(fetchPage(`https://${host}/`)).rejects.toThrow(/Couldn’t reach that site/);
    // Refused by the address check, not because nothing was listening.
    expect(vi.mocked(console.warn).mock.lastCall![1]).toMatch(/public-routable/);
  });
  it('checks where a public site redirects to', async () => {
    const seen: string[] = [];
    const transport = async (url: string, init: RequestInit) => {
      seen.push(url);
      return url.includes('example.com') ? redirect('http://169.254.169.254/latest/meta-data/') : fetchClientMetadataResource(url, init);
    };
    await expect(fetchPage('https://example.com/', transport)).rejects.toThrow(/Couldn’t reach/);
    expect(seen).toEqual(['https://example.com/', 'https://169.254.169.254/latest/meta-data/']);
  });
  it.each(['file:///etc/passwd', 'ftp://example.com/x', 'https://example.com:8443/', 'https://user:pass@example.com/', 'data:text/html,hi'])('never sends %s', async (address) => {
    const transport = vi.fn();
    await expect(fetchPage(address, transport)).rejects.toThrow(/normal web address/);
    await expect(fetchPage('https://example.com/', vi.fn(async () => redirect(address)))).rejects.toThrow(/normal web address/);
    expect(transport).not.toHaveBeenCalled();
  });
});

describe('reading a page', () => {
  it('always uses https, follows redirects and says what it is', async () => {
    const transport = vi.fn(async (url: string, _init: RequestInit) => (url.endsWith('/new') ? html() : redirect('/new')));
    expect(await fetchPage('http://example.com/old#part', transport)).toEqual({ url: 'https://example.com/new', html: '<p>hi</p>' });
    expect(transport.mock.calls[0]![0]).toBe('https://example.com/old');
    expect(new Headers(transport.mock.calls[0]![1].headers).get('user-agent')).toMatch(/^MealPrep/);
  });
  it('gives up on endless redirects', async () => {
    const transport = vi.fn(async () => redirect('/again'));
    await expect(fetchPage('https://example.com/', transport)).rejects.toThrow(/too many times/);
    expect(transport).toHaveBeenCalledTimes(6);
  });
  it.each([[403, /does not allow automatic import/], [402, /does not allow/], [429, /does not allow/], [404, /does not exist/], [500, /error \(500\)/]])('explains a %i and does not retry', async (status, message) => {
    const transport = vi.fn(async () => html('no', {}, status));
    await expect(fetchPage('https://example.com/', transport)).rejects.toThrow(message);
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it('refuses files that are not pages', async () => {
    await expect(fetchPage('https://example.com/', async () => html('x', { 'content-type': 'application/pdf' }))).rejects.toThrow(/not a web page/);
  });
  it('limits the size, also after unpacking', async () => {
    const big = Buffer.alloc(6 * 1024 * 1024, 'a');
    await expect(fetchPage('https://example.com/', async () => html(big))).rejects.toThrow(/too large/);
    await expect(fetchPage('https://example.com/', async () => html(gzipSync(big), { 'content-encoding': 'gzip' }))).rejects.toThrow(/too large/);
    expect((await fetchPage('https://example.com/', async () => html(gzipSync('<b>ok</b>'), { 'content-encoding': 'gzip' }))).html).toBe('<b>ok</b>');
  });
});
