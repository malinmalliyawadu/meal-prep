import { UNITS, type Unit } from './constants';

/** Accepted on the way in, stored as grams or millilitres. Cups are NZ metric cups. */
const CONVERSIONS: Record<string, { unit: Unit; factor: number }> = {
  kg: { unit: 'g', factor: 1000 }, l: { unit: 'ml', factor: 1000 },
  lb: { unit: 'g', factor: 453.592 }, oz: { unit: 'g', factor: 28.3495 }, cup: { unit: 'ml', factor: 250 },
};
export const INPUT_UNITS = [...UNITS, 'kg', 'l', 'lb', 'oz', 'cup'] as const;
export type InputUnit = (typeof INPUT_UNITS)[number];

export type Amount = { quantity: number | null; unit: Unit | null };

export function toMetric(quantity: number | null, unit: InputUnit | null): Amount {
  const conversion = unit ? CONVERSIONS[unit] : undefined;
  if (!conversion) return { quantity, unit: unit as Unit | null };
  return { quantity: quantity === null ? null : round(quantity * conversion.factor, 1), unit: conversion.unit };
}

export function scaleQuantity(quantity: number | null, servings: number, portions: number): number | null {
  if (servings <= 0 || portions <= 0) throw new RangeError('Servings and portions must be above zero');
  return quantity === null ? null : (quantity * portions) / servings;
}

const FRACTIONS: [number, string][] = [
  [0, ''], [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾'], [1, ''],
];

/** Rounds to what you can measure in a kitchen: whole grams, or simple fractions of a spoon or item. */
export function formatAmount({ quantity, unit }: Amount): string {
  if (quantity === null) return '';
  if (unit === 'g' || unit === 'ml') {
    const rounded = quantity >= 100 ? Math.round(quantity / 5) * 5 : quantity >= 10 ? Math.round(quantity) : Math.max(round(quantity, 1), 0.1);
    if (rounded >= 1000) return `${round(rounded / 1000, 2)} ${unit === 'g' ? 'kg' : 'L'}`;
    return `${rounded} ${unit === 'g' ? 'g' : 'mL'}`;
  }
  const number = formatFraction(quantity);
  if (!unit) return number;
  if (unit === 'tsp' || unit === 'tbsp') return `${number} ${unit}`;
  return `${number} ${quantity > 1 ? plural(unit) : unit}`;
}

function formatFraction(value: number): string {
  let whole = Math.floor(value);
  const rest = value - whole;
  let best = FRACTIONS[0]!;
  for (const option of FRACTIONS) if (Math.abs(option[0] - rest) < Math.abs(best[0] - rest)) best = option;
  if (whole === 0 && best[0] === 0) best = FRACTIONS[1]!; // never show zero of something you need
  if (best[0] === 1) whole += 1;
  return whole ? `${whole}${best[1]}` : best[1];
}

const plural = (unit: string) => (/(ch|s)$/.test(unit) ? `${unit}es` : `${unit}s`);
const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;
