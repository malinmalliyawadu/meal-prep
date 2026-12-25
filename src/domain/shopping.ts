import { AISLE_LABELS, AISLES, type Aisle, type Unit } from './constants';
import { formatAmount, scaleQuantity, type Amount } from './units';

type Line = Amount & { ingredientId: string; name: string; aisle: Aisle; pantryStaple: boolean };
export type Batch = { servings: number; portions: number; ingredients: Line[] };
export type MergedItem = Amount & { name: string; aisle: Aisle; checkAtHome: boolean };

/** NZ measures: a teaspoon is 5 mL and a tablespoon is 15 mL. */
const VOLUME: Partial<Record<Unit, number>> = { tsp: 5, tbsp: 15, ml: 1 };

/**
 * Scales every batch, then adds up lines for the same ingredient.
 * Spoons and millilitres combine because they convert exactly. Grams and millilitres
 * of one thing stay as two lines, because joining them would be a guess.
 */
export function mergeBatches(batches: Batch[]): MergedItem[] {
  const byIngredient = new Map<string, { line: Line; totals: Map<Unit | null, number> }>();
  for (const batch of batches) {
    for (const line of batch.ingredients) {
      const entry = byIngredient.get(line.ingredientId) ?? { line, totals: new Map() };
      byIngredient.set(line.ingredientId, entry);
      const quantity = scaleQuantity(line.quantity, batch.servings, batch.portions);
      if (quantity !== null) entry.totals.set(line.unit, (entry.totals.get(line.unit) ?? 0) + quantity);
    }
  }
  return [...byIngredient.values()].flatMap(({ line, totals }): MergedItem[] => {
    const item = { name: line.name, aisle: line.aisle, checkAtHome: line.pantryStaple };
    // Every line said "to taste", so there is no amount to show.
    if (totals.size === 0) return [{ ...item, quantity: null, unit: null }];
    return combineVolumes(totals).map(([unit, quantity]) => ({ ...item, unit, quantity }));
  }).sort((a, b) => AISLES.indexOf(a.aisle) - AISLES.indexOf(b.aisle) || a.name.localeCompare(b.name, 'en-NZ'));
}

function combineVolumes(totals: Map<Unit | null, number>): [Unit | null, number][] {
  const volumes = [...totals].filter(([unit]) => unit && VOLUME[unit]) as [Unit, number][];
  if (volumes.length < 2) return [...totals];
  const target: Unit = totals.has('ml') ? 'ml' : 'tbsp';
  const total = volumes.reduce((sum, [unit, quantity]) => sum + quantity * VOLUME[unit]!, 0) / VOLUME[target]!;
  return [...[...totals].filter(([unit]) => !unit || !VOLUME[unit]), [target, total]];
}

const SOLD_WHOLE = new Set<Unit | null>([null, 'can', 'bunch', 'packet']);

/** Like a recipe amount, but rounds up things you can only buy whole. */
export function formatToBuy({ quantity, unit }: Amount): string {
  if (quantity === null || !SOLD_WHOLE.has(unit)) return formatAmount({ quantity, unit });
  return formatAmount({ quantity: Math.max(1, Math.ceil(quantity - 0.05)), unit });
}

type ListItem = Amount & { name: string; aisle: Aisle; checkAtHome: boolean; ticked: boolean };

/** Splits a list into aisles in walking order, with things to check at home last. */
export function groupItems<T extends ListItem>(items: T[]): { key: Aisle | 'check_at_home'; label: string; items: T[] }[] {
  return [
    ...AISLES.map((aisle) => ({ key: aisle, label: AISLE_LABELS[aisle], items: items.filter((item) => item.aisle === aisle && !item.checkAtHome) })),
    { key: 'check_at_home' as const, label: 'Check at home', items: items.filter((item) => item.checkAtHome) },
  ].filter((group) => group.items.length > 0);
}

/** What is left to get, ready to paste into a message or note. */
export function listAsText(name: string, items: ListItem[]): string {
  const left = items.filter((item) => !item.ticked);
  const groups = groupItems(left).map((group) => [`${group.label}:`, ...group.items.map((item) => `- ${[formatToBuy(item), item.name].filter(Boolean).join(' ')}`)].join('\n'));
  return [name, ...(groups.length ? groups : ['Everything is ticked.'])].join('\n\n');
}
