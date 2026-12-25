import { globSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

it.each(globSync('src/app/**/page.tsx').filter((path) => !path.includes('sign-in')))('%s checks the session', (path) => {
  const source = read(path);
  const entryPoints = source.match(/^export (default )?async function/gm)?.length ?? 0;
  expect(entryPoints).toBeGreaterThan(0);
  expect(source.match(/await requireUser\(\)/g)).toHaveLength(entryPoints);
});
it.each(globSync('src/**/*.{ts,tsx}').filter((path) => /^'use server'/m.test(read(path))))('every action in %s checks the session first', (path) => {
  const actions = read(path).split(/^export async function /m).slice(1);
  expect(actions.length).toBeGreaterThan(0);
  for (const action of actions) expect(action.split('\n')[1]).toContain('await requireUser()');
});
it.each(globSync('src/app/api/**/route.ts').filter((path) => !/api\/(auth|health)\//.test(path)))('%s checks the session first', (path) => {
  const handlers = read(path).split(/^export async function (?=[A-Z]+\()/m).slice(1);
  expect(handlers.length).toBeGreaterThan(0);
  for (const handler of handlers) expect(handler.split('\n')[1]).toContain('await isSignedIn()');
});
