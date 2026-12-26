import type { ActionResult } from '@/app/actions';

/** Runs a server action and returns the problem to show, or nothing. */
export const problemWith = async (action: Promise<ActionResult>): Promise<string> => (await action.catch((problem) => {
  if (problem?.digest?.startsWith('NEXT_')) throw problem; // Next uses this to redirect
  return { error: 'Couldn’t reach the server. Try again.' };
}))?.error ?? '';
