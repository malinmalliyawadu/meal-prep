import { Ban, Heart, Meh, ThumbsUp } from 'lucide-react';
import type { Rating } from '@/domain/constants';
import { RATING_LABELS } from '@/domain/cooks';

export const RATING_ICONS = { love: Heart, good: ThumbsUp, ok: Meh, not_again: Ban };

export function RatingTag({ rating }: { rating: Rating }) {
  const Icon = RATING_ICONS[rating];
  return <span className="rating-tag"><Icon aria-hidden fill={rating === 'love' ? 'currentColor' : 'none'} />{RATING_LABELS[rating]}</span>;
}
