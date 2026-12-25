import { mcpAddresses } from '../lib/claude';
import { ServiceError } from '../services/errors';

export const READ = { readOnlyHint: true, openWorldHint: false };
/** Adds a record and changes nothing that exists. */
export const ADD = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
/** Replaces saved values. The reply includes what was there before. */
export const CHANGE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

/** Runs the work and answers in JSON. Problems the user can fix come back as an error Claude can read. */
export async function reply(work: () => Promise<unknown>) {
  try {
    return { content: [{ type: 'text' as const, text: JSON.stringify(await work()) }] };
  } catch (error) {
    if (!(error instanceof ServiceError)) console.error(error);
    const text = error instanceof ServiceError ? error.message : 'Something went wrong on the server, so nothing was changed. Try again.';
    return { isError: true, content: [{ type: 'text' as const, text }] };
  }
}

export const link = (path: string) => new URL(path, mcpAddresses().resource).href;
export const both = <T>(change: { before: T; after: T }, view: (record: T) => unknown) => ({ before: view(change.before), after: view(change.after) });
