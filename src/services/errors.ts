import { z } from 'zod';

export type ErrorCode = 'not_found' | 'invalid' | 'conflict';

/** A problem the person can act on. The message is safe to show on the site or return from a tool. */
export class ServiceError extends Error {
  constructor(readonly code: ErrorCode, message: string) {
    super(message);
    this.name = 'ServiceError';
  }
}

export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new ServiceError('invalid', result.error.issues.map((issue) => {
    const [field, row, ...rest] = issue.path;
    if (typeof row === 'number') return `${String(field)} ${row + 1}${rest.length ? ` ${rest.join(' ')}` : ''}: ${issue.message}`;
    return issue.path.length ? `${issue.path.join(' ')}: ${issue.message}` : issue.message;
  }).join('\n'));
}
