import type { ActionResult } from '@/app/actions';

/** Runs an action that redirects when it works. Gives back the problem when it does not. */
export async function problemFrom(action: Promise<ActionResult>): Promise<string> {
  try {
    return (await action)?.error ?? '';
  } catch (problem) {
    if (String((problem as { digest?: unknown }).digest ?? '').startsWith('NEXT_')) throw problem; // Next uses this to redirect
    return 'Couldn’t reach the server. Try again.';
  }
}
