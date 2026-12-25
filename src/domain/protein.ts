import { PROTEIN_TARGET } from './constants';

/** Compares an estimate with the target. Never changes the recipe. */
export function describeProtein(grams: number | null): string | null {
  if (grams === null) return null;
  const amount = Math.round(grams);
  const { min, max } = PROTEIN_TARGET;
  if (amount < min) return `${min - amount} g under your ${min} to ${max} g target`;
  if (amount > max) return `${amount - max} g over your ${min} to ${max} g target`;
  return `Within your ${min} to ${max} g target`;
}
