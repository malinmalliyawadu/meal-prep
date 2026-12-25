import { formatDate } from './dates';
import type { Rating } from './constants';

export const RATING_LABELS: Record<Rating, string> = { love: 'Love', good: 'Good', ok: 'OK', not_again: 'Not again' };

export type CookStats = {
  timesMade: number;
  /** Latest known date. Empty when never made, or when no cook has an exact date. */
  lastMade: string | null;
  /** What is known when there is no exact date. */
  lastMadeNote: string | null;
  lastRating: Rating | null;
};

export function describeCooks({ timesMade, lastMade, lastMadeNote }: CookStats): string {
  if (timesMade === 0) return 'Not made yet';
  const times = timesMade === 1 ? 'Made once' : timesMade === 2 ? 'Made twice' : `Made ${timesMade} times`;
  if (lastMade) return timesMade === 1 ? `${times}, on ${formatDate(lastMade)}` : `${times}, last on ${formatDate(lastMade)}`;
  return lastMadeNote ? `${times} (${lastMadeNote})` : times;
}
