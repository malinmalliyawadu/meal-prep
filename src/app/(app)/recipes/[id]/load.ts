import { notFound } from 'next/navigation';
import { cache } from 'react';
import { DEFAULT_PORTIONS, MAX_PORTIONS } from '@/domain/constants';
import { ServiceError } from '@/services/errors';
import { getRecipe } from '@/services/recipes';

export const loadRecipe = cache(async (id: string) => {
  try {
    return await getRecipe(id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
});

export function readPortions(value: unknown): number {
  const portions = Number(value);
  return Number.isInteger(portions) && portions >= 1 && portions <= MAX_PORTIONS ? portions : DEFAULT_PORTIONS;
}
