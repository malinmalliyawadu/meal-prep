import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Executor } from '../db';
import { ingredients, recipes, shoppingListBatches, shoppingListItems, shoppingLists } from '../db/schema';
import { AISLES, DEFAULT_PORTIONS, MAX_PORTIONS } from '../domain/constants';
import { isWater } from '../domain/ingredient-line';
import { matchKey, toNzName } from '../domain/ingredient-names';
import { mergeBatches } from '../domain/shopping';
import { INPUT_UNITS, toMetric } from '../domain/units';
import { parse, ServiceError } from './errors';
import { getRecipe } from './recipes';

const listName = z.string().trim().min(1, 'Name the list').max(200);
export const newListInput = z.strictObject({
  name: listName.optional(),
  batches: z.array(z.strictObject({
    recipeId: z.uuid('Use a recipe id'),
    portions: z.int('Use a whole number').min(1).max(MAX_PORTIONS).default(DEFAULT_PORTIONS),
  })).min(1, 'Choose at least one batch').max(20),
});

const itemIds = z.array(z.uuid('Use an item id')).min(1).max(500).optional();
export const listChangesInput = z.strictObject({
  name: listName.optional(),
  archived: z.boolean().optional(),
  tick: itemIds,
  untick: itemIds,
  /** Moves items out of "check at home" because you have run out. */
  need: itemIds,
  /** Takes items off the list. They can be put back with restore. */
  remove: itemIds,
  restore: itemIds,
  add: z.array(z.strictObject({
    name: z.string().trim().min(1, 'Name the item').max(200),
    quantity: z.number().positive('Use a quantity above zero, or leave it out').max(100_000).nullish(),
    unit: z.enum(INPUT_UNITS).nullish(),
    aisle: z.enum(AISLES).optional(),
  })).min(1).max(100).optional(),
}).refine((change) => Object.values(change).some((value) => value !== undefined), 'Say what to change')
  .refine((change) => !change.tick?.some((id) => change.untick?.includes(id)), 'The same item cannot be ticked and unticked')
  .refine((change) => !change.remove?.some((id) => change.restore?.includes(id)), 'The same item cannot be removed and restored');

export type NewList = z.input<typeof newListInput>;
export type ListChanges = z.input<typeof listChangesInput>;
export type ShoppingList = Awaited<ReturnType<typeof getShoppingList>>;
export type ShoppingItem = ShoppingList['items'][number];

const missing = () => new ServiceError('not_found', 'That shopping list does not exist.');

/** One list. With no id, the newest list still in use. */
export async function getShoppingList(id?: string, db: Executor = getDb()) {
  if (id !== undefined && !z.uuid().safeParse(id).success) throw missing();
  const [list] = await db.select().from(shoppingLists)
    .where(id ? eq(shoppingLists.id, id) : isNull(shoppingLists.archivedAt)).orderBy(desc(shoppingLists.createdAt)).limit(1);
  if (!list) throw id ? missing() : new ServiceError('not_found', 'There is no shopping list yet. Create one from a recipe or batch.');
  const batches = await db.select({ recipeId: recipes.id, name: recipes.name, colour: recipes.colour, portions: shoppingListBatches.portions })
    .from(shoppingListBatches).innerJoin(recipes, eq(recipes.id, shoppingListBatches.recipeId)).where(eq(shoppingListBatches.listId, list.id)).orderBy(asc(recipes.name));
  const rows = await db.select().from(shoppingListItems)
    .where(and(eq(shoppingListItems.listId, list.id), isNull(shoppingListItems.archivedAt))).orderBy(asc(shoppingListItems.position));
  return {
    ...list, batches,
    items: rows.map(({ id, name, quantity, unit, aisle, checkAtHome, tickedAt, addedByHand }) => ({ id, name, quantity, unit, aisle, checkAtHome, ticked: tickedAt !== null, addedByHand })),
  };
}

export async function listShoppingLists({ archived = false }: { archived?: boolean } = {}, db: Executor = getDb()) {
  const live = sql`${shoppingListItems.id} is not null and ${shoppingListItems.archivedAt} is null`;
  return db.select({
    id: shoppingLists.id, name: shoppingLists.name, createdAt: shoppingLists.createdAt,
    total: sql<number>`(count(*) filter (where ${live}))::int`,
    ticked: sql<number>`(count(*) filter (where ${live} and ${shoppingListItems.tickedAt} is not null))::int`,
  }).from(shoppingLists).leftJoin(shoppingListItems, eq(shoppingListItems.listId, shoppingLists.id))
    .where(archived ? isNotNull(shoppingLists.archivedAt) : isNull(shoppingLists.archivedAt))
    .groupBy(shoppingLists.id).orderBy(desc(shoppingLists.createdAt)).limit(100);
}

/** Builds a list from batches. The items are a copy, so editing a recipe later never changes them. */
export async function createShoppingList(input: NewList, db: Executor = getDb()) {
  const { name, batches } = parse(newListInput, input);
  return db.transaction(async (tx) => {
    const chosen = [];
    for (const { recipeId, portions } of batches) {
      const recipe = await getRecipe(recipeId, tx);
      if (recipe.archivedAt) throw new ServiceError('conflict', `${recipe.name} is archived. Restore it before shopping for it.`);
      if (recipe.status === 'draft') throw new ServiceError('conflict', `${recipe.name} is still a draft. Review it before shopping for it.`);
      chosen.push({ recipe, portions });
    }
    const empty = [...new Set(chosen.filter(({ recipe }) => !recipe.ingredients.length).map(({ recipe }) => recipe.name))];
    if (empty.length) throw new ServiceError('conflict', `${empty.join(' and ')} ${empty.length > 1 ? 'have' : 'has'} no ingredients yet. Add them first, or leave ${empty.length > 1 ? 'them' : 'it'} out.`);

    // Recipes list water, but nobody shops for it.
    const items = mergeBatches(chosen.map(({ recipe, portions }) => ({ ...recipe, portions }))).filter((item) => !isWater(item.name));
    const defaultName = [...new Set(chosen.map(({ recipe }) => recipe.name))].join(', ').slice(0, 200);
    const [list] = await tx.insert(shoppingLists).values({ name: name ?? defaultName }).returning({ id: shoppingLists.id });
    await tx.insert(shoppingListBatches).values(chosen.map(({ recipe, portions }) => ({ listId: list!.id, recipeId: recipe.id, portions })));
    if (items.length) await tx.insert(shoppingListItems).values(items.map((item, position) => ({ listId: list!.id, position, ...item })));
    return getShoppingList(list!.id, tx);
  });
}

/** Changes a list and returns it before and after. */
export async function updateShoppingList(id: string, input: ListChanges, db: Executor = getDb()) {
  const { name, archived, tick, untick, need, remove, restore, add } = parse(listChangesInput, input);
  if (!z.uuid().safeParse(id).success) throw missing();
  return db.transaction(async (tx) => {
    await tx.select({ id: shoppingLists.id }).from(shoppingLists).where(eq(shoppingLists.id, id)).for('update');
    const before = await getShoppingList(id, tx);

    const mentioned = [...new Set([tick, untick, need, remove, restore].flatMap((ids) => ids ?? []))];
    if (mentioned.length) {
      const found = await tx.select({ id: shoppingListItems.id }).from(shoppingListItems).where(and(eq(shoppingListItems.listId, id), inArray(shoppingListItems.id, mentioned)));
      const unknown = mentioned.filter((item) => !found.some((row) => row.id === item));
      if (unknown.length) throw new ServiceError('not_found', `Not on this list: ${unknown.join(', ')}`);
    }
    const set = async (ids: string[] | undefined, values: Partial<typeof shoppingListItems.$inferInsert>) => {
      if (ids) await tx.update(shoppingListItems).set(values).where(inArray(shoppingListItems.id, ids));
    };
    await set(tick, { tickedAt: new Date() });
    await set(untick, { tickedAt: null });
    await set(need, { checkAtHome: false });
    await set(remove, { archivedAt: new Date() });
    await set(restore, { archivedAt: null });
    if (add) await addItems(tx, id, add);
    await tx.update(shoppingLists).set({ name, ...(archived !== undefined && { archivedAt: archived ? new Date() : null }), updatedAt: new Date() }).where(eq(shoppingLists.id, id));
    return { before, after: await getShoppingList(id, tx) };
  });
}

/** Adds items by hand, using the aisle already known for that ingredient when none is given. */
async function addItems(tx: Executor, listId: string, items: NonNullable<z.output<typeof listChangesInput>['add']>) {
  const [last] = await tx.select({ position: sql<number>`coalesce(max(${shoppingListItems.position}), -1)` }).from(shoppingListItems).where(eq(shoppingListItems.listId, listId));
  const named = items.map((item) => ({ ...item, name: toNzName(item.name) }));
  const known = await tx.select({ key: ingredients.matchKey, aisle: ingredients.aisle }).from(ingredients).where(inArray(ingredients.matchKey, named.map((item) => matchKey(item.name))));
  await tx.insert(shoppingListItems).values(named.map(({ name, quantity, unit, aisle }, i) => ({
    listId, name, position: last!.position + 1 + i, addedByHand: true,
    aisle: aisle ?? known.find((row) => row.key === matchKey(name))?.aisle ?? 'other',
    ...toMetric(quantity ?? null, unit ?? null),
  })));
}
